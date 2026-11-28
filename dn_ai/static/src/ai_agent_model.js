/** @odoo-module **/
import { fields, Record } from "@mail/model/export";

/**
 * Minimal mail-store model for `ai.agent`.
 *
 * `discuss.channel.ai_agent_id` is a relational field inside the mail store,
 * and the store refuses relations pointing at unknown models ("No target model
 * ai.agent exists"). Defining the Record class registers it in the
 * `discuss.model` registry, which is what the store iterates over.
 */
export class AiAgent extends Record {
    static _name = "ai.agent";

    /** @type {string} */
    name;
    /** @type {string} */
    subtitle;
}

AiAgent.register();
