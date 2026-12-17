import { createAdminClient } from '../supabase/admin';

export interface CheckoutEvent {
  stage: string;
  ok: boolean;
  quoteId?: string | null;
  orderId?: string | null;
  locale?: string | null;
  statusCode?: number | null;
  message?: string | null;
  detail?: Record<string, unknown> | null;
}

/**
 * Best-effort checkout telemetry. Never throws: losing a diagnostic line must
 * never break a payment attempt.
 */
export async function logCheckoutEvent(event: CheckoutEvent): Promise<void> {
  try {
    const sb = createAdminClient();
    await sb.from('checkout_events').insert({
      stage: event.stage.slice(0, 60),
      ok: event.ok,
      quote_id: event.quoteId ?? null,
      order_id: event.orderId ?? null,
      locale: event.locale ?? null,
      status_code: event.statusCode ?? null,
      message: event.message ? event.message.slice(0, 900) : null,
      detail: event.detail ?? null,
    });
  } catch {
    /* diagnostics only */
  }
}
