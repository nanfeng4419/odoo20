/** @odoo-module **/
import { _t } from "@web/core/l10n/translation";
import { registry } from "@web/core/registry";

/**
 * Open an AI conversation in Odoo's own chat window.
 *
 * Every surface that used to build a bespoke panel (the floating button, the
 * "Ask AI" action in a chatter, the AI menu entry) funnels through this
 * service, so they all end up in the same native `mail.ChatWindow` the
 * Enterprise assistant uses.
 *
 * Why the native window instead of a hand-rolled panel:
 *   - messages are rendered by `mail.Message`, so markdown, tables, images,
 *     attachment cards, replies and reactions all behave exactly as they do in
 *     the rest of Odoo, and improvements to the mail client apply for free;
 *   - the composer is `mail.Composer`, which already handles HTML, mentions,
 *     attachments, paste and drag & drop;
 *   - the window docks, folds, remembers its position and survives navigation
 *     between views, which a floating panel anchored to the DOM cannot do.
 */
export const dnAiChatLauncher = {
    dependencies: ["mail.store", "orm", "notification"],

    start(env, services) {
        const { orm, notification } = services;
        const store = services["mail.store"];

        /**
         * Open `channelId` in a native chat window, creating it when absent.
         *
         * `getOrFetch` (not `openChatWindow` on a bare id) is what makes this
         * work for a conversation the store has never seen: it fetches the
         * channel, its members and its last messages first.
         */
        async function openChannel(channelId) {
            const channel = await store["discuss.channel"].getOrFetch(channelId);
            if (!channel) {
                throw new Error(_t("This AI conversation does not exist."));
            }
            await channel.openChatWindow({ focus: true });
            return channel;
        }

        return {
            async openDefault() {
                const data = await orm.call("ai.agent", "dn_ai_get_default_channel", []);
                if (!data) {
                    return;
                }
                return openChannel(data.channel_id);
            },

            /** Open the conversation bound to one record (chatter "Ask AI"). */
            async openForRecord(resModel, resId) {
                const data = await orm.call("ai.session", "dn_ai_get_record_channel", [
                    resModel,
                    resId,
                ]);
                return openChannel(data.channel_id);
            },

            openChannel,

            /** Report a failure without leaving the user with a dead button. */
            reportError(error) {
                notification.add(error?.message || _t("The AI chat could not be opened."), {
                    type: "danger",
                });
            },
        };
    },
};

registry.category("services").add("dn_ai.chat_launcher", dnAiChatLauncher);
