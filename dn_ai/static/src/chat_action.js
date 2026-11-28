/** @odoo-module **/
import { Component, onWillStart, proxy } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { _t } from "@web/core/l10n/translation";
import { useService } from "@web/core/utils/hooks";

/**
 * Client action behind the "AI" menu.
 *
 * The conversation is shown by the native chat window, which floats above the
 * current screen. This action is therefore only a backdrop: it opens the window
 * on arrival, and offers a button to reopen it if the user closed it, instead of
 * leaving the content area empty.
 */
export class DnAiChatAction extends Component {
    static template = "dn_ai.ChatAction";

    setup() {
        this.launcher = useService("dn_ai.chat_launcher");
        this.state = proxy({ busy: false });
        onWillStart(() => this.open());
    }

    get labels() {
        return {
            title: _t("AI Assistant"),
            subtitle: _t(
                "The conversation is shown in the chat window, so you can keep working on the current screen."
            ),
            open: _t("Open the assistant"),
        };
    }

    async open() {
        if (this.state.busy) {
            return;
        }
        this.state.busy = true;
        try {
            await this.launcher.openDefault();
        } catch (error) {
            this.launcher.reportError(error);
        } finally {
            this.state.busy = false;
        }
    }
}

registry.category("actions").add("dn_ai.chat", DnAiChatAction);
