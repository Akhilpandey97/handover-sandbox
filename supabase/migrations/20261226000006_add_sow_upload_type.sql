-- Allow 'sow' as an upload_type for SOW document uploads from the portal.
ALTER TABLE public.merchant_portal_uploads
  DROP CONSTRAINT merchant_portal_uploads_upload_type_check;

ALTER TABLE public.merchant_portal_uploads
  ADD CONSTRAINT merchant_portal_uploads_upload_type_check
  CHECK (upload_type = ANY (ARRAY[
    'postman_collection'::text,
    'api_screenshot'::text,
    'customer_document'::text,
    'sow'::text
  ]));
