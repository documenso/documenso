-- Fields saved before overflow modes existed have no "overflow" key. Sealing reads the raw
-- row and treats a missing key as 'crop', while the field meta schemas fill in their
-- default when parsed (editor, signing view, template copies), so the two disagreed.
-- Writing the value explicitly makes them agree, and leaves a missing key to only ever
-- mean a newly created field.
--
-- Text fields keep the behaviour they were created with ('crop'). Email, date and
-- signature fields are aligned to the 'auto' default their schemas already apply.
--
-- V1 envelopes are skipped since they never render overflow.
--
-- The "type" discriminator goes first so an existing one wins, while null, non-object or
-- type-less meta still ends up with one. Without it the result would fail schema parsing.
UPDATE "Field" AS f
SET "fieldMeta" = jsonb_build_object('type', lower(f."type"::text))
  || COALESCE(CASE WHEN jsonb_typeof(f."fieldMeta") = 'object' THEN f."fieldMeta" END, '{}'::jsonb)
  || jsonb_build_object('overflow', CASE WHEN f."type" = 'TEXT' THEN 'crop' ELSE 'auto' END)
FROM "Envelope" AS e
WHERE f."envelopeId" = e."id"
  AND e."internalVersion" = 2
  AND f."type" IN ('TEXT', 'EMAIL', 'DATE', 'SIGNATURE')
  AND (jsonb_typeof(f."fieldMeta") IS DISTINCT FROM 'object' OR NOT (f."fieldMeta" ? 'overflow'));
