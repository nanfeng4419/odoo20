/** @odoo-module **/
import { Component, t, useProps } from "@odoo/owl";
import { useSubEnv } from "@web/owl2/utils";
import { Dialog } from "@web/core/dialog/dialog";
import { _t } from "@web/core/l10n/translation";

import { DnAiChat } from "./chat";

/**
 * The chat panel wrapped in a modal dialog.
 *
 * `dialog.add(DnAiChatDialog, {...})` gives us a consistent Odoo dialog
 * (header, close button, focus handling) while the conversation itself stays
 * in the reusable DnAiChat component.
 */
export class DnAiChatDialog extends Component {
    static template = "dn_ai.ChatDialog";
    static components = { Dialog, DnAiChat };

    props = useProps({
        channelId: t.number().optional(),
        close: t.function().optional(),
    });

    setup() {
        // Owl 3 slots have their own scope, so the chat component cannot read
        // this.props directly. Publish the channel through the sub environment,
        // which is inherited by every child of the dialog.
        useSubEnv({ dnAiChannelId: this.props.channelId || false });
    }

    get title() {
        return _t("Ask AI");
    }
}
