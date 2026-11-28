/** @odoo-module **/
import {
    Component,
    markup,
    onMounted,
    onPatched,
    onWillStart,
    proxy,
    signal,
    t,
    useProps,
} from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";
import { _t } from "@web/core/l10n/translation";

import { runDnAiClientTools } from "./client_tools";
import {
    dnAiFileIcon,
    dnAiFormatSize,
    uploadDnAiAttachment,
} from "./attachment_utils";

/**
 * Standalone AI chat panel.
 *
 * Kept outside of the Discuss internals on purpose: the agent loop posts plain
 * chatter messages, so any surface able to read a channel can render the
 * conversation. This gives us a stable place to show tool progress,
 * confirmation cards and question cards.
 */
export class DnAiChat extends Component {
    static template = "dn_ai.Chat";

    props = useProps({
        action: t.object().optional(),
        actionId: t.any().optional(),
        className: t.string().optional(),
        state: t.object().optional(),
        // Chatter button can open the dialog on a specific conversation.
        channelId: t.number().optional(),
        // The floating panel renders its own title bar, so the panel inside it
        // hides this one to avoid two stacked headers.
        hideHeader: t.boolean().optional(),
    });

    // Literal text in an Owl template is invisible to the PO extractor, so
    // every user-facing string goes through a getter backed by _t().
    get labels() {
        return {
            agentFallback: _t("AI"),
            emptyTitle: _t("Ask about your records, or tell me what to change."),
            emptyHint: _t("The assistant reads and writes data with your own access rights."),
            thinking: _t("Thinking…"),
            send: _t("Send"),
            attachFile: _t("Attach files"),
            removeFile: _t("Remove"),
            dropHint: _t("Drop the files here"),
            steps: _t("Working steps"),
        };
    }

    // Owl 3 dropped `useRef`: refs are signals created up-front and bound from
    // the template with t-ref="this.scrollRef".
    scrollRef = signal.ref();
    fileInputRef = signal.ref();

    setup() {
        this.orm = useService("orm");
        this.notification = useService("notification");

        const params = this.props.action?.params || {};
        // The dialog passes the channel through sub-env because Owl 3 slots
        // have their own scope and cannot read the parent component's props.
        const envChannel = this.env.dnAiChannelId || false;
        this.state = proxy({
            channelId: envChannel || this.props.channelId || params.channel_id || false,
            agentName: "",
            messages: [],
            rows: [],
            input: "",
            busy: false,
            sessionId: false,
            pending: false,
            attachments: [],
            dragActive: false,
            stepsOpen: false,
        });

        // A depth counter, not a boolean: `dragleave` fires every time the
        // pointer crosses a child element, which would flicker the overlay.
        this._dragDepth = 0;

        // Scroll after Owl has actually written the transcript to the DOM.
        //
        // `onMounted` covers the first paint (the panel is re-created every
        // time it is opened, so this is the common case); `onPatched` covers
        // later refreshes. A bare `requestAnimationFrame` inside `refresh()`
        // is not enough: it races the initial render and measures the empty
        // list, which is exactly why the panel used to open at the very top.
        onMounted(() => this._scrollToBottomNow());
        onPatched(() => {
            if (this._scrollPending) {
                this._scrollPending = false;
                this._scrollToBottomNow();
            }
        });

        onWillStart(async () => {
            await this.loadChannel();
        });
    }

    async loadChannel() {
        if (!this.state.channelId) {
            const data = await this.orm.call("ai.agent", "dn_ai_get_default_channel", []);
            if (!data) {
                return;
            }
            this.state.channelId = data.channel_id;
            this.state.agentName = data.agent_name;
            this.state.sessionId = data.session_id;
        }
        await this.refresh();
    }

    async refresh() {
        if (!this.state.channelId) {
            return;
        }
        const data = await this.orm.call("discuss.channel", "dn_ai_fetch_messages", [
            this.state.channelId,
        ]);
        // Chatter bodies are sanitised server-side; `markup` keeps the HTML
        // instead of escaping the tags into visible text.
        // Only label the first message of a consecutive run by the same author,
        // like every other chat UI does.
        let previousAuthor = null;
        this.state.messages = data.messages.map((message) => {
            const showAuthor = message.author_name !== previousAuthor;
            previousAuthor = message.author_name;
            return {
                ...message,
                body: markup(message.body || ""),
                attachments: message.attachments || [],
                is_step: Boolean(message.is_step),
                showAuthor,
            };
        });
        this.state.rows = this._buildRows(this.state.messages);
        this.state.agentName = data.agent_name || this.state.agentName;
        this.state.sessionId = data.session_id;
        this.state.pending = data.pending;
        this.scrollToBottom();
    }

    /**
     * Fold runs of tool steps into groups.
     *
     * An agent answering a request like "create this sales order" posts ten
     * one-line progress messages ("搜索 Contact", "已创建 Product", …) and one
     * answer. Rendered as bubbles they bury the answer. A run of steps becomes
     * a single collapsible line: collapsed by default when it is in the past,
     * so the transcript reads as question → answer with the machinery tucked
     * away, but still one click from the full trail.
     */
    _buildRows(messages) {
        const rows = [];
        let group = null;
        for (const message of messages) {
            if (message.is_step) {
                if (!group) {
                    group = { isGroup: true, id: `steps-${message.id}`, steps: [] };
                    rows.push(group);
                }
                group.steps.push(message);
                continue;
            }
            group = null;
            rows.push(message);
        }
        return rows;
    }

    get stepRows() {
        return this.state.rows.filter((row) => row.isGroup);
    }

    /**
     * A group is expanded when the agent is still working (its steps are the
     * only feedback) or when the user opened it by hand.
     */
    isGroupOpen(group) {
        if (this.state.stepsOpen) {
            return true;
        }
        // The last row being a group means the turn is still in progress.
        return this.state.busy && this.state.rows[this.state.rows.length - 1] === group;
    }

    toggleSteps() {
        this.state.stepsOpen = !this.state.stepsOpen;
    }

    /**
     * Request a scroll to the latest message.
     *
     * The actual scroll happens in `onPatched`, once Owl has written the new
     * messages into the DOM — measuring any earlier gives the *previous*
     * transcript height. The rAF below is only a safety net for refreshes that
     * change nothing (no patch is scheduled then).
     */
    scrollToBottom() {
        this._scrollPending = true;
        requestAnimationFrame(() => {
            if (this._scrollPending) {
                this._scrollPending = false;
                this._scrollToBottomNow();
            }
        });
    }

    _scrollToBottomNow() {
        const el = this.scrollRef();
        if (!el) {
            return;
        }
        el.scrollTop = el.scrollHeight;
        // Messages arrive as HTML: images and web fonts can still change the
        // height right after the patch, which would leave us a few lines short
        // of the bottom. Re-apply on the next two frames; the operation is
        // idempotent and cheap.
        requestAnimationFrame(() => {
            el.scrollTop = el.scrollHeight;
            requestAnimationFrame(() => {
                el.scrollTop = el.scrollHeight;
            });
        });
    }

    get placeholder() {
        return _t("Ask anything about your data…");
    }

    get sendDisabled() {
        const hasContent = (this.state.input || "").trim() ||
            this.state.attachments.some((file) => !file.uploading);
        return Boolean(this.state.busy) || !hasContent;
    }

    fileIcon(file) {
        return dnAiFileIcon(file);
    }

    fileSize(file) {
        return dnAiFormatSize(file.size);
    }

    async onKeydown(ev) {
        if (ev.key === "Enter" && !ev.shiftKey) {
            ev.preventDefault();
            await this.send();
        }
    }

    // ------------------------------------------------------------------
    // attachments
    // ------------------------------------------------------------------
    openFilePicker() {
        const input = this.fileInputRef();
        if (input) {
            input.click();
        }
    }

    async onFilePicked(ev) {
        const files = Array.from(ev.target.files || []);
        // Reset immediately: picking the same file twice must fire `change`
        // again, which it does not while the value is kept.
        ev.target.value = "";
        await this.uploadFiles(files);
    }

    onPaste(ev) {
        // Screenshots are pasted, not selected. Handling `paste` here is the
        // only way to attach one without a detour through the file system.
        const items = Array.from(ev.clipboardData?.items || []);
        const files = items
            .filter((item) => item.kind === "file")
            .map((item) => item.getAsFile())
            .filter(Boolean);
        if (files.length) {
            ev.preventDefault();
            this.uploadFiles(files);
        }
    }

    onDragOver(ev) {
        if (!ev.dataTransfer?.types?.includes("Files")) {
            return;
        }
        this._dragDepth += 1;
        this.state.dragActive = true;
    }

    onDragLeave() {
        this._dragDepth = Math.max(0, this._dragDepth - 1);
        if (!this._dragDepth) {
            this.state.dragActive = false;
        }
    }

    async onDrop(ev) {
        this._dragDepth = 0;
        this.state.dragActive = false;
        if (this.state.busy) {
            return;
        }
        const files = Array.from(ev.dataTransfer?.files || []);
        if (files.length) {
            await this.uploadFiles(files);
        }
    }

    /**
     * Upload every file, showing a chip per file straight away.
     *
     * The chip appears *before* the request completes so a slow upload still
     * gives feedback; it is marked `uploading` until the server answers, and is
     * dropped again if that answer is an error.
     */
    async uploadFiles(files) {
        if (!files.length || !this.state.channelId) {
            return;
        }
        const pending = files.map((file) => ({
            id: `tmp-${Date.now()}-${file.name}-${Math.random().toString(36).slice(2, 8)}`,
            name: file.name,
            size: file.size,
            mimetype: file.type || "",
            uploading: true,
        }));
        this.state.attachments.push(...pending);

        await Promise.all(pending.map(async (placeholder, index) => {
            try {
                const attachment = await uploadDnAiAttachment(this.state.channelId, files[index]);
                const target = this.state.attachments.find((item) => item.id === placeholder.id);
                if (!target) {
                    return; // removed by the user while uploading
                }
                Object.assign(target, {
                    id: attachment.id,
                    name: attachment.name,
                    size: attachment.size,
                    mimetype: attachment.mimetype,
                    uploading: false,
                });
            } catch (error) {
                this.removeAttachment(placeholder.id);
                this.notification.add(error.message || _t("The upload failed."), {
                    type: "danger",
                });
            }
        }));
    }

    removeAttachment(id) {
        this.state.attachments = this.state.attachments.filter((file) => file.id !== id);
    }

    async send() {
        const body = (this.state.input || "").trim();
        const uploaded = this.state.attachments.filter((file) => !file.uploading);
        if ((!body && !uploaded.length) || this.state.busy) {
            return;
        }
        if (this.state.attachments.some((file) => file.uploading)) {
            this.notification.add(_t("Please wait for the uploads to finish."), {
                type: "warning",
            });
            return;
        }
        this.state.busy = true;
        this.state.input = "";
        // Clear the chips optimistically: the message is about to be posted and
        // the files become part of the transcript, so keeping them in the input
        // would let the user send them twice.
        this.state.attachments = [];
        try {
            const result = await this.orm.call("ai.session", "dn_ai_send_message", [
                this.state.channelId,
                body,
            ], {
                // keyword argument of the model method: the files the model has
                // to read for this turn.
                attachment_ids: uploaded.map((file) => file.id),
            });
            this.state.sessionId = result.session_id;
            this.state.pending = result.pending;
            await this.refresh();
            await this._runClientTools(result.client_tools);
        } catch (error) {
            // Put the draft back so a failed turn does not silently eat the
            // message (or the attached files) the user just composed.
            this.state.input = body;
            this.state.attachments = uploaded;
            this.notification.add(error.message || _t("The AI request failed."), {
                type: "danger",
            });
        } finally {
            this.state.busy = false;
        }
    }

    async onChoice(value) {
        if (this.state.busy || !this.state.sessionId) {
            return;
        }
        this.state.busy = true;
        try {
            const kind = this.state.pending?.type === "question" ? "question" : "confirmation";
            const result = await this.orm.call("ai.session", "dn_ai_resume", [
                this.state.sessionId,
                { kind, value },
            ]);
            this.state.pending = result.pending;
            await this.refresh();
            await this._runClientTools(result.client_tools);
        } catch (error) {
            this.notification.add(error.message || _t("The AI request failed."), {
                type: "danger",
            });
        } finally {
            this.state.busy = false;
        }
    }

    /**
     * Execute the browser actions the server queued for this turn.
     *
     * The transcript is refreshed *before* this runs on purpose: opening a
     * view unmounts the panel, and any state update after that point is lost.
     */
    async _runClientTools(clientTools) {
        if (!clientTools || !clientTools.length) {
            return;
        }
        await runDnAiClientTools(this.env, clientTools);
    }
}

registry.category("actions").add("dn_ai.chat", DnAiChat);
