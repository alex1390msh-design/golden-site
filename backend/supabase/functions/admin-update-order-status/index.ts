import { createClient } from "npm:@supabase/supabase-js@2";

const origin = Deno.env.get("SITE_URL") ?? "https://alex1390msh-design.github.io";
const corsHeaders = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" } });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "ابتدا وارد حساب مدیر شو." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "تنظیمات سرور کامل نیست." }, 500);
  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await userClient.auth.getUser();
  if (authError || !auth.user) return json({ error: "نشست معتبر نیست." }, 401);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: membership, error: membershipError } = await admin.from("admin_users").select("user_id").eq("user_id", auth.user.id).maybeSingle();
  if (membershipError) return json({ error: "بررسی دسترسی انجام نشد." }, 500);
  if (!membership) return json({ error: "دسترسی مدیر ندارید." }, 403);

  let body: { order_id?: unknown; new_status?: unknown; note?: unknown };
  try { body = await req.json(); } catch { return json({ error: "درخواست نامعتبر است." }, 400); }
  if (typeof body.order_id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.order_id)) return json({ error: "شناسه سفارش معتبر نیست." }, 400);
  if (body.new_status !== "cancelled" && body.new_status !== "fulfilled") {
    return json({ error: "از این مسیر فقط لغو سفارش در انتظار پرداخت یا تکمیل سفارش پرداخت‌شده مجاز است. تأیید پرداخت فقط با callback معتبر درگاه انجام می‌شود." }, 400);
  }
  if (typeof body.note !== "string" || body.note.trim().length < 2 || body.note.trim().length > 500) return json({ error: "یادداشت وضعیت باید بین ۲ تا ۵۰۰ نویسه باشد." }, 400);

  const { data: order, error: readError } = await admin.from("orders").select("id,order_number,status").eq("id", body.order_id).maybeSingle();
  if (readError) return json({ error: "خواندن سفارش ناموفق بود." }, 500);
  if (!order) return json({ error: "سفارش پیدا نشد." }, 404);
  const allowed = (order.status === "pending" && body.new_status === "cancelled") ||
    (order.status === "paid" && body.new_status === "fulfilled");
  if (!allowed) return json({ error: "تغییر وضعیت مجاز نیست؛ وضعیت فعلی سفارش با این عملیات سازگار نیست." }, 409);

  const { data: updated, error: updateError } = await admin.from("orders")
    .update({ status: body.new_status }).eq("id", order.id).eq("status", order.status)
    .select("id,order_number,status,total_toman,created_at").maybeSingle();
  if (updateError) return json({ error: "به‌روزرسانی سفارش انجام نشد." }, 500);
  if (!updated) return json({ error: "وضعیت سفارش هم‌زمان تغییر کرده؛ فهرست را تازه کن." }, 409);

  const { error: logError } = await admin.from("order_status_events").insert({
    order_id: order.id, old_status: order.status, new_status: body.new_status,
    note: body.note.trim(), changed_by: auth.user.id,
  });
  if (logError) return json({ error: "وضعیت تغییر کرد اما ثبت تاریخچه ناموفق بود؛ بررسی فنی لازم است." }, 500);
  return json({ order: updated, message: "وضعیت سفارش به‌روزرسانی شد." });
});
