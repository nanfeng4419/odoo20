/** @odoo-module **/
import { registry } from "@web/core/registry";

/**
 * Browser-side tools that an AI session can trigger.
 *
 * A tool runs on the server (it touches the ORM), but opening a view or
 * refining a search can only happen in the browser. The server therefore
 * returns a `client_tool` payload, and this module is what actually executes
 * it — without it the transcript claims "opened the list view" while the
 * screen never changes.
 *
 * Tools receive `(env, params)` and may return a value; a return value is sent
 * back to the server as the tool result for two-way tools.
 */
export const dnAiClientTools = registry.category("dn_ai.client_tools");

/**
 * Open a window action and keep the menu in sync.
 *
 * `params.action` must be a **full action dictionary** (server side uses
 * `action._get_action_dict()`); passing a bare id renders nothing.
 *
 * The action may carry `res_id`, which is what makes a form view open the
 * record the assistant just created. Without it the browser would land on the
 * list and the user would have to find the new row themselves.
 */
dnAiClientTools.add("show_view", async (env, params) => {
    const { action, options = {}, menuId = null } = params;
    if (!action) {
        throw new Error("show_view requires a complete action description");
    }
    const actionOptions = { ...options };
    if (menuId) {
        // Dropping the breadcrumb keeps the back button from showing a trail of
        // AI-opened views, and `onActionReady` highlights the right menu entry.
        actionOptions.clearBreadcrumbs = true;
        actionOptions.onActionReady = () => env.services.menu?.setCurrentMenu(menuId);
    }
    await env.services.action.doAction(action, actionOptions);
    return "Success";
});

/**
 * Refine the search view of the current action (filters, group bys, order…).
 *
 * The search model lives inside the list/kanban controller, so the panels
 * listen to this bus event instead of trying to reach into another component.
 */
dnAiClientTools.add("adjust_view", async (env, params) => {
    const { switchViewType } = params;
    if (switchViewType) {
        try {
            await env.services.action.switchView(switchViewType);
        } catch {
            // Not in an action window (or the view type is unavailable): fall
            // through to the search refinement, which still applies.
            env.services.notification?.add(
                `Cannot switch to ${switchViewType} here.`,
                { type: "warning" }
            );
        }
    }
    env.bus.trigger("DN_AI_ADJUST_SEARCH", params);
    return "Success";
});

/**
 * Run every action queued by the server for the current turn.
 *
 * A navigation is the last thing to happen: once `doAction` runs, the chat
 * component that called us may be unmounted, so anything after it would be
 * lost.
 */
export async function runDnAiClientTools(env, clientTools) {
    const results = [];
    for (const tool of clientTools || []) {
        const { name, params } = tool;
        const handler = dnAiClientTools.get(name, null);
        if (!handler) {
            console.warn(`dn_ai: unknown client tool "${name}"`);
            results.push({ name, error: `Unknown client tool: ${name}` });
            continue;
        }
        try {
            const value = await handler(env, params || {});
            results.push({ name, value: value === undefined ? "Success" : value });
        } catch (error) {
            console.warn(`dn_ai: client tool "${name}" failed`, error);
            results.push({ name, error: error?.message || String(error) });
        }
    }
    return results;
}
