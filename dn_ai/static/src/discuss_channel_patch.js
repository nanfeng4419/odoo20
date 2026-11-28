/** @odoo-module **/
import { DiscussChannel } from "@mail/discuss/core/common/discuss_channel_model";
import { fields } from "@mail/model/export";
import { patch } from "@web/core/utils/patch";

/**
 * Teach the mail store about AI conversations.
 *
 * The mail client only renders threads whose `channel_type` is listed in
 * `chatChannelTypes`; without this patch an `ai_chat` channel exists in the
 * database but never shows up in the Discuss sidebar.
 */
patch(DiscussChannel.prototype, {
    setup() {
        super.setup(...arguments);
        this.ai_agent_id = fields.One("ai.agent");
    },

    get chatChannelTypes() {
        return [...super.chatChannelTypes, "ai_chat"];
    },

    get isAiChat() {
        return this.channel_type === "ai_chat";
    },
});
