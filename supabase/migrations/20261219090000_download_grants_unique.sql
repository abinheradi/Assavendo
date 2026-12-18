-- One grant per purchased line and file.
--
-- payment_intent.succeeded and checkout.session.completed can both fire, and the success page
-- reconciles on top of the webhook. markOrderPaid returns early when the order is already paid,
-- but a concurrent pair can still reach the grant insert: this index makes the second insert a
-- no-op instead of a second usable download link.
create unique index if not exists download_grants_item_file_key
  on public.download_grants (order_item_id, file_id)
  where file_id is not null;
