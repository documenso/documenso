# Known Issues: Field Overflow (V2 Envelopes)

Issues found while surfacing the `overflow` setting for text fields in the V2 envelope editor.

## 1. V2 editor forms silently drop `overflow` from field meta — fixed

**Affected:** Name, Initials and Number field forms in `apps/remix/app/components/forms/editor/` (and, invisibly, Radio, Checkbox and Dropdown).

**Cause:**

- Each form builds its schema with `Z<Type>FieldMeta.pick({...})` and, on mount, calls `onValueChange` with only the picked keys.
- `updateSelectedFieldMeta` in `envelope-editor-fields-page.tsx` replaced the whole `fieldMeta` object, so any key a form didn't pick was removed. A field with `overflow` set through the API lost it just by being selected in the editor.

**Fix:** `updateSelectedFieldMeta` now merges the form's output into the stored meta (`ZFieldMetaSchema.parse({ ...selectedField.fieldMeta, ...fieldMeta })`), so keys a form has no control for survive. Covered by `packages/app-tests/e2e/envelope-editor-v2/envelope-field-settings-preserve-meta.spec.ts`.

## 2. Email, Date and Signature overflow is API-only — by design

`editor-field-email-form.tsx`, `editor-field-date-form.tsx` and `editor-field-signature-form.tsx` pick `overflow` and keep its value, but intentionally render no control for it. Text is the only field type whose overflow mode is configurable in the editor; for the other types it can only be set through the API.
