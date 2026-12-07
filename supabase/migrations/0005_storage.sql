insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-photos', 'post-photos', false, 3000000, array['image/jpeg'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "post-photos insert into own folder"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'post-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "post-photos read live posts"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'post-photos'
  and private.is_live_photo(name)
);
