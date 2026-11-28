/** @odoo-module **/
import { patch } from "@web/core/utils/patch";
import { withSearchProps } from "@web/search/with_search/with_search";
import { View } from "@web/views/view";
import { useSubEnv } from "@web/owl2/utils";
import { t } from "@odoo/owl";

/**
 * Carry the `ai` payload from the action options down to the two places that
 * actually use it.
 *
 * The Community `View` is built around whitelists, and the payload has to
 * survive both of them:
 *
 * 1. `View.loadView` rebuilds `withSearchProps` and then deletes every key that
 *    isn't declared in the module-level `withSearchProps` shape. `ai` isn't
 *    declared, so it is dropped before `WithSearch` ever sees it — and
 *    `SearchModel.load` (where filters, group-bys and the domain are applied)
 *    is only reachable through those props. Declaring the key is what fixes it.
 * 2. Pivot and graph freeze their measures and grouping into `modelParams`,
 *    built from the arch while the controller is being created. Those values
 *    can't be expressed as a search facet, so they have to be injected here.
 */
if (!("ai" in withSearchProps)) {
    withSearchProps.ai = t.object().optional();
}

/** Turn `["a", "b"]` or `[{field_name, intervals}]` into `"a"` / `"b:month"`. */
function toGroupBySpecs(groupBys) {
    const specs = [];
    for (const groupBy of groupBys || []) {
        if (typeof groupBy === "string") {
            specs.push(groupBy);
        } else if (groupBy?.field_name) {
            for (const interval of groupBy.intervals || []) {
                specs.push(`${groupBy.field_name}:${interval}`);
            }
        }
    }
    return specs;
}

patch(View.prototype, {
    setup() {
        super.setup(...arguments);
        if (this.props.ai) {
            // The user is talking to the AI, not typing in the search bar;
            // stealing the focus would interrupt the conversation.
            useSubEnv({
                config: {
                    ...this.env.config,
                    disableSearchBarAutofocus: true,
                },
            });
        }
    },

    async loadView(props) {
        const result = await super.loadView(...arguments);
        const aiProps = props.ai;
        if (!aiProps || !this.componentProps) {
            return result;
        }

        const modelParams = this.componentProps.modelParams;
        if (modelParams) {
            if (props.type === "pivot") {
                if (aiProps.measures?.length) {
                    modelParams.metaData.activeMeasures = aiProps.measures;
                }
                const colGroupBys = toGroupBySpecs(aiProps.colGroupBys);
                if (colGroupBys.length) {
                    modelParams.metaData.colGroupBys = colGroupBys;
                }
                if (aiProps.sortedColumn) {
                    // An empty groupId means "sort on the total column".
                    modelParams.metaData.sortedColumn = {
                        groupId: [[], []],
                        measure: aiProps.sortedColumn.measure,
                        order: aiProps.sortedColumn.order,
                    };
                }
            } else if (props.type === "graph") {
                // A graph shows one measure and one mode, unlike pivot.
                for (const key of ["measure", "mode", "order", "stacked", "cumulated"]) {
                    if (aiProps[key] !== undefined && aiProps[key] !== null) {
                        modelParams[key] = aiProps[key];
                    }
                }
                if (aiProps.groupBys?.length) {
                    modelParams.groupBy = aiProps.groupBys;
                }
            }
        }
        // Downstream code must not mistake the payload for a view prop.
        delete this.componentProps.ai;

        return result;
    },
});
