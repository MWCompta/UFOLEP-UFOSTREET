-- Bucket public des ressources de dispositif (logos). Le schéma `storage` n'existe que sur Supabase.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('program-assets', 'program-assets', true, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
    on conflict (id) do nothing;

    create policy program_assets_select on storage.objects
      for select to anon, authenticated
      using (bucket_id = 'program-assets');

    create policy program_assets_insert on storage.objects
      for insert to authenticated
      with check (bucket_id = 'program-assets' and public.is_architect());

    create policy program_assets_update on storage.objects
      for update to authenticated
      using (bucket_id = 'program-assets' and public.is_architect())
      with check (bucket_id = 'program-assets' and public.is_architect());

    create policy program_assets_delete on storage.objects
      for delete to authenticated
      using (bucket_id = 'program-assets' and public.is_architect());
  end if;
end $$;
