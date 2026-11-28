/** @odoo-module **/
import { Composer } from "@mail/core/common/composer";
import { _t } from "@web/core/l10n/translation";
import { patch } from "@web/core/utils/patch";

/**
 * Make the native composer behave around a running agent turn.
 *
 * Two things a plain chat does not need:
 *   - the send button must be inert while the agent is answering, otherwise a
 *     second question lands in the middle of a turn;
 *   - the placeholder should say what is happening, because the wait can last
 *     several seconds and a silent frozen composer looks broken.
 */
patch(Composer.prototype, {
    get isDnAiBusy() {
        return Boolean(this.props.composer.targetThread?.isAiGenerating);
    },

    get isSendButtonDisabled() {
        return this.isDnAiBusy || super.isSendButtonDisabled;
    },

    async sendMessage() {
        if (this.isDnAiBusy) {
            this.env.services.notification.add(
                _t("Please wait for the assistant to finish its answer."),
                { type: "warning" }
            );
            return;
        }
        return super.sendMessage();
    },

    get placeholder() {
        if (this.isDnAiBusy) {
            return _t("The assistant is answering…");
        }
        return super.placeholder;
    },
});
