/** @odoo-module **/
import { patch } from "@web/core/utils/patch";
import { useBus } from "@web/core/utils/hooks";
import { PivotController } from "@web/views/pivot/pivot_controller";
import { PivotModel } from "@web/views/pivot/pivot_model";
import { computeReportMeasures } from "@web/views/utils";

/**
 * Let `adjust_view` change which measures a pivot shows.
 *
 * The measure row is part of the pivot metadata, which lives on the model, so
 * the only way to reach it from a bus event is through the controller. This is
 * a no-op when the current view isn't a pivot.
 */
patch(PivotController.prototype, {
    setup() {
        super.setup(...arguments);
        useBus(this.env.bus, "DN_AI_ADJUST_MODEL", async ({ detail }) => {
            const { measures } = detail || {};
            if (!(this.model instanceof PivotModel) || !measures?.length) {
                return;
            }
            // A load may be in flight; toggling on top of it would write into
            // metadata that is about to be replaced.
            await Promise.resolve(this.model.race.getCurrentProm());

            const metaData = this.model._buildMetaData();
            const knownMeasures = computeReportMeasures(
                metaData.fields,
                metaData.fieldAttrs,
                [...(metaData.activeMeasures || [])]
            );
            const wanted = measures.filter((measure) => measure in knownMeasures);
            if (!wanted.length) {
                return;
            }
            const active = metaData.activeMeasures || [];
            // Toggling is symmetric, so deactivate the ones that must go too —
            // otherwise the AI would only ever add measures.
            const toToggle = new Set([
                ...wanted.filter((measure) => !active.includes(measure)),
                ...active.filter((measure) => !wanted.includes(measure)),
            ]);
            for (const measure of toToggle) {
                await this.model.toggleMeasure(measure);
            }
        });
    },
});
