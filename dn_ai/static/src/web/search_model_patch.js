/** @odoo-module **/
import { SearchModel } from "@web/search/search_model";
import { GROUPABLE_TYPES } from "@web/search/utils/misc";
import { patch } from "@web/core/utils/patch";

/**
 * Let an AI turn reshape the current search, not just navigate.
 *
 * The Community `SearchModel` has no notion of "apply this filter by name", so
 * `adjust_view` had nowhere to land: the client tool fired a bus event that no
 * component listened to. These helpers translate the tool's declarative
 * parameters (filter names, field searches, a raw domain) into the imperative
 * toggles the search model already exposes.
 *
 * Every entry point is defensive: an AI may name a filter that the current
 * search view doesn't define (it looked at another action, or the view was
 * customised). Dropping the unknown entry is far better than throwing inside a
 * bus handler, which would silently abort the remaining adjustments.
 */
const CHAR_FIELDS = ["char", "html", "many2many", "many2one", "one2many", "text", "properties"];

patch(SearchModel.prototype, {
    /**
     * A field can become an ad-hoc group by only if it is groupable and of a
     * type the group-by machinery understands. The Community model doesn't
     * expose such a predicate, so provide one.
     */
    dnAiCanGroupBy(fieldName, field) {
        return Boolean(
            field && field.groupable !== false && fieldName !== "id" && GROUPABLE_TYPES.includes(field.type)
        );
    },

    /**
     * Apply the declarative payload produced by the `adjust_view` client tool.
     *
     * @param {Object} params
     * @param {Array} [params.filters] names (or `{field_name, selected_periods}`)
     * @param {Array} [params.groupBys] names (or `{field_name, intervals}`)
     * @param {Array} [params.fieldSearches] `{search_field, value}` pairs
     * @param {Array} [params.customDomain] a domain in JSON-ish form
     */
    async dnAiApplySearch({ filters, groupBys, fieldSearches, customDomain } = {}) {
        for (const filter of filters || []) {
            if (typeof filter === "string") {
                const [searchItem] = this.getSearchItems(
                    (item) => item.type === "filter" && [item.name, item.fieldName].includes(filter)
                );
                if (searchItem && !searchItem.isActive) {
                    this.toggleSearchItem(searchItem.id);
                }
            } else if (filter && filter.field_name && filter.selected_periods) {
                // A date filter names its generator ids; toggling the same
                // period twice would cancel itself out, hence the Set.
                const [searchItem] = this.getSearchItems(
                    (item) => item.type === "dateFilter" && item.fieldName === filter.field_name
                );
                if (searchItem) {
                    for (const periodId of new Set(filter.selected_periods)) {
                        this.toggleParentFilter(searchItem.id, periodId);
                    }
                }
            }
        }

        for (const groupBy of groupBys || []) {
            if (typeof groupBy === "string") {
                const [searchItem] = this.getSearchItems(
                    (item) => item.type === "groupBy" && [item.name, item.fieldName].includes(groupBy)
                );
                if (searchItem && !searchItem.isActive) {
                    this.toggleSearchItem(searchItem.id);
                } else if (!searchItem) {
                    const field = this.searchViewFields[groupBy];
                    if (!this.dnAiCanGroupBy(groupBy, field)) {
                        continue;
                    }
                    this.createNewGroupBy(groupBy);
                }
            } else if (groupBy && groupBy.field_name && groupBy.intervals) {
                const [firstInterval, ...otherIntervals] = groupBy.intervals;
                if (!firstInterval) {
                    continue;
                }
                const findItem = () =>
                    this.getSearchItems(
                        (item) =>
                            item.type === "dateGroupBy" && item.fieldName === groupBy.field_name
                    )[0];
                let intervalsToToggle = groupBy.intervals;
                if (!findItem()) {
                    // No date group by exists yet: create one on the first
                    // interval, then toggle only the remaining intervals.
                    const field = this.searchViewFields[groupBy.field_name];
                    if (field && ["date", "datetime"].includes(field.type)) {
                        this.createNewGroupBy(groupBy.field_name, { interval: firstInterval });
                    }
                    intervalsToToggle = otherIntervals;
                }
                const searchItem = findItem();
                for (const interval of intervalsToToggle) {
                    if (searchItem) {
                        this.toggleDateGroupBy(searchItem.id, interval);
                    }
                }
            }
        }

        for (const searchObject of fieldSearches || []) {
            const { search_field: fieldName, value } = searchObject || {};
            if (!fieldName) {
                continue;
            }
            const [searchItem] = this.getSearchItems(
                (item) => item.type === "field" && item.fieldName === fieldName
            );
            if (!searchItem) {
                continue;
            }
            this.addAutoCompletionValues(searchItem.id, {
                value,
                label: `${value}`,
                operator:
                    searchItem.operator ||
                    (CHAR_FIELDS.includes(searchItem.fieldType) ? "ilike" : "="),
            });
        }

        if (customDomain && customDomain.length) {
            await this.splitAndAddDomain(customDomain);
        }
    },

    /**
     * Honour `props.ai` handed to the view when it is first opened.
     *
     * Only applies on a cold load: when `config.state` is present the user is
     * coming back to a saved search, and replaying the AI filters on top would
     * duplicate them.
     */
    async load(config, ...rest) {
        const result = await super.load(config, ...rest);
        if (config.ai && !config.state) {
            await this.dnAiApplySearch({
                filters: config.ai.selectedFilters,
                groupBys: config.ai.selectedGroupBys,
                fieldSearches: config.ai.search,
                customDomain: config.ai.customDomain,
            });
        }
        return result;
    },
});
