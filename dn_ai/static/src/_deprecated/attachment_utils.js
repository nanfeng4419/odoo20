/** @odoo-module **/
import { _t } from "@web/core/l10n/translation";

/**
 * Upload one file to an AI conversation.
 *
 * Uses a plain `fetch` with `FormData` because the payload is binary: the
 * regular RPC helper serialises JSON and cannot carry a file. The route is an
 * `http` one (not `jsonrpc`) and validates the CSRF token, hence the explicit
 * field below.
 *
 * @param {number} channelId
 * @param {File} file
 * @returns {Promise<object>} `{id, name, mimetype, size, kind, readable}`
 * @throws {Error} with a user-readable message on any failure
 */
export async function uploadDnAiAttachment(channelId, file) {
    const formData = new FormData();
    formData.append("csrf_token", odoo.csrf_token);
    formData.append("channel_id", channelId);
    formData.append("ufile", file, file.name);

    const response = await fetch("/dn_ai/upload_attachment", {
        method: "POST",
        body: formData,
    });
    if (!response.ok) {
        throw new Error(_t("The upload failed (HTTP %s).", response.status));
    }
    let data;
    try {
        data = await response.json();
    } catch {
        // A redirect to the login page yields HTML; surface that as an error
        // instead of a confusing "Unexpected token <" in the console.
        throw new Error(_t("The upload failed. Please reload the page and try again."));
    }
    if (data.error) {
        throw new Error(data.error);
    }
    return data;
}

/**
 * Human readable file size, mirroring the server side helper.
 */
export function dnAiFormatSize(size) {
    const value = size || 0;
    if (value < 1024) {
        return `${value} B`;
    }
    if (value < 1024 * 1024) {
        return `${(value / 1024).toFixed(1)} kB`;
    }
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Icon name for a file, from a small set that exists in the Odoo 20 icon
 * wishlist (`fa-*` renders nothing here).
 */
export function dnAiFileIcon(attachment) {
    const mimetype = attachment.mimetype || "";
    if (mimetype.startsWith("image/")) {
        return "image";
    }
    if (mimetype === "application/pdf") {
        return "description";
    }
    return "attach_file";
}
