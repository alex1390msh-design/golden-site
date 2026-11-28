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

  let body: { product_id?: unknown; change?: unknown; reason?: unknown };
  try { body = await req.json(); } catch { return json({ error: "درخواست نامعتبر است." }, 400); }
  if (typeof body.product_id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.product_id)) return json({ error: "شناسه محصول معتبر نیست." }, 400);
  const change = Number(body.change);
  if (!Number.isSafeInteger(change) || change === 0 || Math.abs(change) > 1000000) return json({ error: "تغییر موجودی باید عدد صحیح غیرصفر باشد." }, 400);
  if (typeof body.reason !== "string" || body.reason.trim().length < 2 || body.reason.trim().length > 240) return json({ error: "دلیل تغییر موجودی را وارد کن (۲ تا ۲۴۰ نویسه)." }, 400);

  const { data: product, error: readError } = await admin.from("products").select("id,name,stock_quantity").eq("id", body.product_id).maybeSingle();
  if (readError) return json({ error: "خواندن موجودی فعلی ناموفق بود." }, 500);
  if (!product) return json({ error: "محصول پیدا نشد." }, 404);
  const before = Number(product.stock_quantity);
  const after = before + change;
  if (!Number.isSafeInteger(after) || after < 0 || after > 10000000) return json({ error: "موجودی جدید باید بین صفر تا ده میلیون باشد." }, 400);

  const { data: updated, error: updateError } = await admin.from("products").update({ stock_quantity: after }).eq("id", product.id).eq("stock_quantity", before).select("id,name,stock_quantity").maybeSingle();
  if (updateError) return json({ error: "به‌روزرسانی موجودی انجام نشد." }, 500);
  if (!updated) return json({ error: "موجودی هم‌زمان تغییر کرده؛ فهرست را تازه کن و دوباره تلاش کن." }, 409);

  const { error: logError } = await admin.from("stock_movements").insert({
    product_id: product.id, product_name: product.name, quantity_before: before,
    quantity_change: change, quantity_after: after, reason: body.reason.trim(), changed_by: auth.user.id,
  });
  if (logError) return json({ error: "موجودی تغییر کرد اما ثبت سابقه ناموفق بود؛ پشتیبانی فنی باید بررسی کند." }, 500);
  return json({ product: updated, movement: { before, change, after }, message: "موجودی با موفقیت به‌روزرسانی شد." });
});
