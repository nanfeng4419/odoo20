/** @odoo-module **/
import { _t } from "@web/core/l10n/translation";
import { registerComposerAction } from "@mail/core/common/composer_actions";

/**
 * "Ask AI" action inside a record's chatter.
 *
 * Opens the record-scoped conversation in the native chat window, exactly like
 * the Enterprise assistant: the message the user is writing stays in the
 * chatter, and the AI answers next to it instead of in a modal that hides the
 * form being discussed.
 */
registerComposerAction("dn_ai_ask", {
    icon: "star",
    name: () => _t("Ask AI"),
    sequence: 15,
    sequenceQuick: 15,
    condition: ({ composer, owner }) =>
        Boolean(owner.env.inChatter && composer.targetThread?.model &&
                composer.targetThread?.id),
    onSelected: async ({ composer, owner }, ev) => {
        ev?.stopPropagation?.();
        const thread = composer.targetThread;
        const launcher = owner.env.services["dn_ai.chat_launcher"];
        try {
            await launcher.openForRecord(thread.model, thread.id);
        } catch (error) {
            launcher.reportError(error);
        }
    },
});
