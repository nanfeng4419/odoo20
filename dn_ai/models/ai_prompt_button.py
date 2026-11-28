# -*- coding: utf-8 -*-
from odoo import api, fields, models


class AIPromptButton(models.Model):
    _name = "ai.prompt.button"
    _inherit = ["mail.render.mixin"]
    _description = "Suggested prompt shown above the chat input"
    _order = 'sequence, id'

    name = fields.Char(required=True, translate=True)
    sequence = fields.Integer(default=10)
    prompt = fields.Html(
        required=True, translate=True,
        help="Prompt sent to the agent. QWeb expressions such as "
             "{{object.name}} are rendered against the record.",
    )
    composer_id = fields.Many2one("ai.composer", index='btree_not_null', ondelete='cascade')

    def _compute_render_model(self):
        for button in self:
            button.render_model = (button.composer_id.focused_model_id.model
                                   or 'res.partner')

    def _render_prompt(self, rendering_record_id=None):
        """Return the prompt as an AI message part list."""
        self.ensure_one()
        model = self.render_model
        body = self.prompt or ''
        if rendering_record_id and model and model in self.env:
            record = self.env[model].browse(rendering_record_id).exists()
            if record:
                body = self.env['ir.qweb']._render(
                    'dn_ai.ai_prompt_button_render',
                    {'button': self, 'record': record},
                )
        text = self.env['mail.render.mixin']._render_template(
            body, model or 'res.partner',
            [rendering_record_id] if rendering_record_id else [],
            engine='inline_template',
        ) if rendering_record_id else body
        if isinstance(text, dict):
            text = next(iter(text.values()), '')
        return [{'type': 'text', 'text': str(text)}]
