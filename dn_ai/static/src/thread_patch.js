/** @odoo-module **/
import { Thread } from "@mail/core/common/thread_model";
import { _t } from "@web/core/l10n/translation";
import { patch } from "@web/core/utils/patch";

import { runDnAiClientTools } from "./client_tools";

/**
 * Let the native composer drive the agent loop.
 *
 * In Odoo 20's mail, sending a message from a chat window goes through
 * `Thread.post()`: it posts to the server, inserts the result in the store and
 * renders it. For an AI conversation there is one extra step — the agent has to
 * answer — which is what this patch adds.
 *
 * The order matters and mirrors the Enterprise module:
 *   1. `super.post()` first, so the user's own message is stored and rendered
 *      immediately. The agent can take several seconds, and a message that only
 *      appears once the answer is ready feels broken.
 *   2. Then the agent runs, receiving the id of the message that was just
 *      stored — no need to re-send the text, and the attachments are read from
 *      where the composer put them.
 *
 * `isAiGenerating` is a UI-only flag: it disables the send button and changes
 * the composer placeholder while the loop runs, so a second message cannot be
 * sent into a turn that is still in flight.
 */
patch(Thread.prototype, {
    setup() {
        super.setup(...arguments);
        this.isAiGenerating = false;
    },

    get isDnAiChat() {
        return this.channel?.channel_type === "ai_chat";
    },

    async post(body, postData = {}, extraData = {}) {
        const message = await super.post(body, postData, extraData);
        if (!message || !this.isDnAiChat || this.isAiGenerating) {
            // Nothing was posted, this is not an AI conversation, or a turn is
            // already running (only reachable programmatically: the composer is
            // disabled meanwhile). Interleaving two turns in one session would
            // corrupt the agent's history, so the extra message is just posted.
            return message;
        }
        const { orm, notification } = this.store.env.services;
        this.isAiGenerating = true;
        try {
            const payload = await orm.call("ai.session", "dn_ai_submit_message", [
                this.channel.id,
                message.id,
            ]);
            // The agent posts its steps and answer as regular messages. They
            // also arrive over the bus, but that is asynchronous and can be
            // delayed; fetching once right away makes the answer appear the
            // moment the request completes.
            await this.fetchMessages({ fetchParams: { after: message.id } });
            // `dn_ai_pending` (the confirmation card) travels with the channel
            // payload, so a turn that ends in a question needs a channel re-read
            // — `getOrFetch` caches on `fetchChannelInfoState`, hence the reset.
            this.channel.fetchChannelInfoState = "not_fetched";
            await this.store["discuss.channel"].getOrFetch(this.channel.id);
            // Browser actions (open a view, refine a search) can only run here.
            // `payload.client_tools` is drained server-side, so this happens
            // exactly once per turn.
            await runDnAiClientTools(this.store.env, payload?.client_tools);
        } catch (error) {
            notification.add(error?.message || _t("The AI request failed."), {
                type: "danger",
            });
        } finally {
            this.isAiGenerating = false;
        }
        return message;
    },
});
