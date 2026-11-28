/** @odoo-module **/
import { Component, proxy, t, useProps } from "@odoo/owl";
import { _t } from "@web/core/l10n/translation";
import { useService } from "@web/core/utils/hooks";
import { patch } from "@web/core/utils/patch";
import { ChatWindow } from "@mail/core/common/chat_window";

import { runDnAiClientTools } from "./client_tools";

/**
 * Confirmation / question card inside the native chat window.
 *
 * The agent pauses when a tool needs approval or when it needs an answer; the
 * choices have to be live buttons, which a chat message cannot provide (message
 * bodies are sanitised on the way in and a stored `<button>` loses its
 * behaviour). The card is therefore rendered by the chat window itself from
 * `channel.dn_ai_pending`, while the message keeps a written trace of what was
 * asked.
 */
export class DnAiPendingRequest extends Component {
    static template = "dn_ai.PendingRequest";

    props = useProps({
        thread: t.object(),
    });

    setup() {
        this.store = useService("mail.store");
        this.orm = useService("orm");
        this.notification = useService("notification");
        this.state = proxy({ busy: false, freeText: "" });
    }

    get request() {
        return this.props.thread?.channel?.dn_ai_pending || false;
    }

    get isQuestion() {
        return this.request?.type === "question";
    }

    get title() {
        return this.isQuestion ? _t("The assistant has a question") : _t("Confirm the action");
    }

    get labels() {
        return {
            send: _t("Send"),
            freeText: _t("Or type your own answer…"),
        };
    }

    async onChoice(value) {
        if (this.state.busy) {
            return;
        }
        await this._submit({
            kind: this.isQuestion ? "question" : "confirmation",
            value,
        });
    }

    async onFreeText() {
        const value = (this.state.freeText || "").trim();
        if (!value || this.state.busy) {
            return;
        }
        await this._submit({
            kind: this.isQuestion ? "question" : "confirmation",
            value: this.isQuestion ? [value] : value,
        });
    }

    async _submit(response) {
        this.state.busy = true;
        try {
            const payload = await this.orm.call("ai.session", "dn_ai_resume", [
                this.request.session_id,
                response,
            ]);
            this.state.freeText = "";
            // `dn_ai_pending` travels with the channel payload, so the channel
            // has to be re-read for the card to disappear; the messages are
            // fetched as well so the agent's next steps show up immediately.
            // `getOrFetch` is cached on `fetchChannelInfoState`, which has to be
            // invalidated first or the stale payload is returned.
            const channel = this.props.thread.channel;
            channel.fetchChannelInfoState = "not_fetched";
            await this.store["discuss.channel"].getOrFetch(channel.id);
            await this.props.thread.fetchMessages();
            // Answering can trigger the same browser actions a typed message
            // does ("yes, open it"): run them here too, or the agent would
            // announce a navigation that never happens.
            await runDnAiClientTools(this.env, payload?.client_tools);
        } catch (error) {
            this.notification.add(error?.message || _t("The AI request failed."), {
                type: "danger",
            });
        } finally {
            this.state.busy = false;
        }
    }
}

ChatWindow.components = { ...ChatWindow.components, DnAiPendingRequest };

patch(ChatWindow.prototype, {
    get dnAiPendingRequest() {
        return this.channel?.channel_type === "ai_chat" ? this.channel.dn_ai_pending : false;
    },

    get attClass() {
        // The agent answers in Markdown, which produces tables and code blocks
        // that the plain mail look leaves unstyled (a table renders with no
        // borders and 1px padding, i.e. as a run-on wall of text). The marker
        // class scopes that styling to this window only: ordinary chat windows
        // must keep the stock look.
        return {
            ...super.attClass,
            o_dn_ai_chat_window: this.channel?.channel_type === "ai_chat",
        };
    },
});
