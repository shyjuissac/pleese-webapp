/*
# Add INSERT policy for spec-documents storage bucket

## Problem
The `spec-documents` storage bucket has SELECT, UPDATE, and DELETE policies
for `anon` and `authenticated` roles, but is missing an INSERT policy.
This means file uploads to the bucket fail with a permission denied error.

## Changes
1. Add `spec_docs_insert` policy on `storage.objects` for INSERT,
   scoped to `bucket_id = 'spec-documents'`, granted to `anon, authenticated`.

## Notes
- This is a single-tenant app with no auth, so `anon` access is intentional.
- The bucket is private (not public), so files are only accessible via signed URLs.
*/

DROP POLICY IF EXISTS "spec_docs_insert" ON storage.objects;
CREATE POLICY "spec_docs_insert"
ON storage.objects FOR INSERT
TO anon, authenticated
WITH CHECK (bucket_id = 'spec-documents');
