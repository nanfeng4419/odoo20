/** @odoo-module **/
import { patch } from "@web/core/utils/patch";
import { useBus } from "@web/core/utils/hooks";
import { GraphController } from "@web/views/graph/graph_controller";
import { GraphModel } from "@web/views/graph/graph_model";

/**
 * Let `adjust_view` switch the graph's measure, chart type and ordering.
 *
 * A graph only renders one measure at a time, so a list of measures is read as
 * "the first one wins" instead of being toggled like on a pivot.
 */
patch(GraphController.prototype, {
    setup() {
        super.setup(...arguments);
        useBus(this.env.bus, "DN_AI_ADJUST_MODEL", async ({ detail }) => {
            if (!(this.model instanceof GraphModel)) {
                return;
            }
            const { measures, mode, order, stacked, cumulated } = detail || {};
            const defaults = this.model._buildMetaData({});
            const metaData = this.model._buildMetaData({
                measure: measures?.[0] ?? defaults.measure,
                mode: mode ?? defaults.mode,
                order: order ?? defaults.order,
                stacked: stacked ?? defaults.stacked,
                cumulated: cumulated ?? defaults.cumulated,
            });
            const measure = measures?.[0];
            // Only reload the data points when the measure actually changed;
            // mode/order/stacked are pure re-renders of what we already have.
            if (measure && measure in metaData.measures && measure !== defaults.measure) {
                await this.model.updateMetaData({ measure });
            }
            await this.model.updateMetaData({
                mode: mode ?? metaData.mode,
                order: order ?? metaData.order,
                stacked: stacked ?? metaData.stacked,
                cumulated: cumulated ?? metaData.cumulated,
            });
        });
    },
});
