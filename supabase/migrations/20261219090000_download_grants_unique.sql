-- One grant per purchased line and file.
--
-- payment_intent.succeeded and checkout.session.completed can both fire, and the success page
-- reconciles on top of the webhook. markOrderPaid returns early when the order is already paid,
-- but a concurrent pair can still reach the grant insert: this index makes the second insert a
-- no-op instead of a second usable download link.
--
-- The index is deliberately NOT partial. PostgreSQL only infers a partial unique index as an
-- ON CONFLICT target when the statement repeats the predicate, which supabase-js cannot express:
-- `upsert(..., { onConflict: 'order_item_id,file_id' })` needs a plain unique index. A NULL
-- file_id (the file row was deleted) never conflicts, so nothing is lost.
create unique index if not exists download_grants_order_item_file_key
  on public.download_grants (order_item_id, file_id);
