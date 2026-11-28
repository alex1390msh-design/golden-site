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
  if (!authorization?.startsWith("Bearer ")) return json({ error: "برای دریافت فایل ابتدا وارد حساب شو." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "تنظیمات سرور کامل نیست." }, 500);

  const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await userClient.auth.getUser();
  if (authError || !auth.user) return json({ error: "نشست معتبر نیست." }, 401);

  let body: { order_id?: unknown };
  try { body = await req.json(); } catch { return json({ error: "درخواست نامعتبر است." }, 400); }
  if (typeof body.order_id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.order_id)) return json({ error: "شناسه سفارش معتبر نیست." }, 400);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: order, error: orderError } = await admin.from("orders")
    .select("id, order_number, user_id, status").eq("id", body.order_id).eq("user_id", auth.user.id).maybeSingle();
  if (orderError) return json({ error: "بررسی سفارش ناموفق بود." }, 500);
  if (!order) return json({ error: "سفارش پیدا نشد." }, 404);
  if (order.status !== "paid" && order.status !== "fulfilled") return json({ error: "تحویل فقط پس از تأیید قطعی پرداخت امکان‌پذیر است." }, 403);

  const { data: items, error: itemsError } = await admin.from("order_items")
    .select("product_id, product_name, quantity").eq("order_id", order.id);
  if (itemsError || !items?.length) return json({ error: "اقلام سفارش پیدا نشد." }, 500);
  const productIds = [...new Set(items.map((i) => i.product_id).filter(Boolean))] as string[];
  if (!productIds.length) return json({ error: "فایل تحویل برای این سفارش تعریف نشده است." }, 404);
  const { data: products, error: productsError } = await admin.from("products")
    .select("id, name, delivery_file_path").in("id", productIds);
  if (productsError || !products) return json({ error: "خواندن اطلاعات تحویل ناموفق بود." }, 500);

  const deliveries = [];
  for (const item of items) {
    if (!item.product_id) continue;
    const product = products.find((p) => p.id === item.product_id);
    if (!product?.delivery_file_path) continue;
    const path = String(product.delivery_file_path);
    if (!path.startsWith(product.id + "/") || path.includes("..") || path.startsWith("/")) {
      return json({ error: "مسیر فایل محصول معتبر نیست؛ مدیر باید آن را اصلاح کند." }, 500);
    }
    const { data: signed, error: signError } = await admin.storage.from("matinex-deliveries").createSignedUrl(path, 300, { download: true });
    if (signError || !signed?.signedUrl) return json({ error: "ساخت لینک امن دانلود انجام نشد." }, 500);
    deliveries.push({ product_name: product.name, quantity: item.quantity, download_url: signed.signedUrl, expires_in_seconds: 300 });
  }
  if (!deliveries.length) return json({ error: "هنوز فایل تحویل مجازی برای محصولات این سفارش ثبت نشده است." }, 404);
  return json({ order_number: order.order_number, deliveries, message: "لینک‌های دانلود خصوصی هستند و پس از ۵ دقیقه منقضی می‌شوند." });
});
