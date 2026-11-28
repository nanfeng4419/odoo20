/** @odoo-module **/
import { SearchBar } from "@web/search/search_bar/search_bar";
import { patch } from "@web/core/utils/patch";
import { useBus } from "@web/core/utils/hooks";

/**
 * Bridge between the `adjust_view` client tool and the search panel.
 *
 * `client_tools.js` only knows about the bus: the search model lives inside the
 * list/kanban controller, out of reach from a tool handler. So the handler
 * emits `DN_AI_ADJUST_SEARCH` and this patch translates it into real search
 * model calls.
 */
patch(SearchBar.prototype, {
    setup() {
        super.setup(...arguments);
        useBus(this.env.bus, "DN_AI_ADJUST_SEARCH", async ({ detail }) => {
            const searchModel = this.env.searchModel;
            const {
                removeFacets,
                toggleFilters,
                toggleGroupBys,
                applySearches,
                customDomain,
                measures,
                mode,
                order,
                stacked,
                cumulated,
            } = detail || {};

            for (const facetGroupId of removeFacets || []) {
                searchModel.deactivateGroup(facetGroupId);
            }

            await searchModel.dnAiApplySearch({
                filters: toggleFilters,
                groupBys: toggleGroupBys,
                fieldSearches: applySearches,
                customDomain,
            });

            // Measures/mode only make sense on pivot and graph; those
            // controllers listen for their own event so this stays a no-op on
            // list and kanban.
            const hasModelChanges = [mode, order, stacked, cumulated].some(
                (value) => value !== undefined && value !== null
            );
            if ((measures && measures.length) || hasModelChanges) {
                this.env.bus.trigger("DN_AI_ADJUST_MODEL", {
                    measures: measures || [],
                    mode,
                    order,
                    stacked,
                    cumulated,
                });
            }
        });
    },
});
