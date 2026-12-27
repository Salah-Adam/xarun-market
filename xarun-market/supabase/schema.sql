-- Xarun Market backend for the existing Supabase project.
-- Run the whole file once in Supabase Dashboard → SQL Editor.
-- Do not apply drizzle/*.sql. That is the old custom-auth schema.

create table if not exists public.products (
  id integer primary key,
  name text not null,
  price_cents integer not null check (price_cents >= 0),
  category text not null check (category in ('Fashion', 'Electronics', 'Food')),
  description text not null,
  image_path text not null,
  active boolean not null default true,
  sort_order integer not null default 0
);

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id text primary key,
  created_at timestamptz not null default now(),
  user_id uuid not null references auth.users (id),
  customer_name text not null,
  customer_phone text not null,
  customer_city text not null,
  customer_address text not null,
  items jsonb not null,
  total_cents integer not null check (total_cents >= 0),
  method text not null,
  status text not null default 'Received'
);

alter table public.products add column if not exists name text;
alter table public.products add column if not exists price_cents integer;
alter table public.products add column if not exists category text;
alter table public.products add column if not exists description text;
alter table public.products add column if not exists image_path text;
alter table public.products add column if not exists active boolean default true;
alter table public.products add column if not exists sort_order integer default 0;

alter table public.admin_users add column if not exists email text;
alter table public.admin_users add column if not exists created_at timestamptz default now();

alter table public.orders add column if not exists created_at timestamptz default now();
alter table public.orders add column if not exists user_id uuid;
alter table public.orders add column if not exists customer_name text;
alter table public.orders add column if not exists customer_phone text;
alter table public.orders add column if not exists customer_city text;
alter table public.orders add column if not exists customer_address text;
alter table public.orders add column if not exists items jsonb;
alter table public.orders add column if not exists total_cents integer;
alter table public.orders add column if not exists method text;
alter table public.orders add column if not exists status text default 'Received';

create index if not exists orders_user_id_idx on public.orders (user_id);
create index if not exists orders_created_at_idx on public.orders (created_at desc);

-- Reads admin_users as the function owner so storefront policies
-- do not require a direct grant on the allowlist table.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_users
    where user_id = auth.uid()
  );
$$;

create or replace function public.place_order(
  p_id text,
  p_items jsonb,
  p_customer jsonb,
  p_method text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_item jsonb;
  v_product public.products%rowtype;
  v_qty integer;
  v_pid integer;
  v_lines jsonb := '[]'::jsonb;
  v_total integer := 0;
  v_name text;
  v_phone text;
  v_city text;
  v_address text;
begin
  if v_user is null then
    raise exception 'Sign in to place an order';
  end if;

  if p_id is null or p_id !~ '^XM-[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$' then
    raise exception 'Invalid order number';
  end if;

  if jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) < 1
     or jsonb_array_length(p_items) > 40 then
    raise exception 'Invalid cart';
  end if;

  if jsonb_typeof(p_customer) <> 'array' or jsonb_array_length(p_customer) <> 4 then
    raise exception 'Delivery details are required';
  end if;

  v_name := btrim(p_customer ->> 0);
  v_phone := btrim(p_customer ->> 1);
  v_city := btrim(p_customer ->> 2);
  v_address := btrim(p_customer ->> 3);

  if v_name is null or char_length(v_name) < 2 or char_length(v_name) > 240
     or v_phone is null or char_length(v_phone) < 5 or char_length(v_phone) > 40
     or v_city is null or char_length(v_city) < 2 or char_length(v_city) > 240
     or v_address is null or char_length(v_address) < 4 or char_length(v_address) > 240 then
    raise exception 'Check your delivery details';
  end if;

  if p_method not in ('EVC Plus', 'Zaad', 'eDahab', 'Cash on delivery') then
    raise exception 'Choose a payment method';
  end if;

  if exists (select 1 from public.orders where id = p_id and user_id = v_user) then
    return jsonb_build_object('id', p_id);
  end if;

  if exists (select 1 from public.orders where id = p_id) then
    raise exception 'Order number already used';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    if jsonb_typeof(v_item) <> 'array' or jsonb_array_length(v_item) <> 2 then
      raise exception 'Invalid cart item';
    end if;

    v_pid := (v_item ->> 0)::integer;
    v_qty := (v_item ->> 1)::integer;

    if v_qty is null or v_qty < 1 or v_qty > 20 then
      raise exception 'Invalid quantity';
    end if;

    select * into v_product
    from public.products
    where id = v_pid and active = true;

    if not found then
      raise exception 'A product in your cart is no longer available';
    end if;

    v_total := v_total + v_product.price_cents * v_qty;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'product_id', v_product.id,
      'name', v_product.name,
      'qty', v_qty,
      'price_cents', v_product.price_cents
    ));
  end loop;

  insert into public.orders (
    id, user_id, customer_name, customer_phone, customer_city, customer_address,
    items, total_cents, method, status
  ) values (
    p_id, v_user, v_name, v_phone, v_city, v_address,
    v_lines, v_total, p_method, 'Received'
  );

  return jsonb_build_object('id', p_id);
end;
$$;

create or replace function public.track_order(p_id text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'status', status,
    'total_cents', total_cents,
    'method', method
  )
  from public.orders
  where id = p_id;
$$;

create or replace function public.guard_order_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Not allowed';
  end if;

  if new.status not in ('Received', 'Packing', 'Shipped', 'Delivered', 'Cancelled') then
    raise exception 'Invalid status';
  end if;

  if new.id is distinct from old.id
     or new.created_at is distinct from old.created_at
     or new.user_id is distinct from old.user_id
     or new.customer_name is distinct from old.customer_name
     or new.customer_phone is distinct from old.customer_phone
     or new.customer_city is distinct from old.customer_city
     or new.customer_address is distinct from old.customer_address
     or new.items is distinct from old.items
     or new.total_cents is distinct from old.total_cents
     or new.method is distinct from old.method then
    raise exception 'Only order status can be updated';
  end if;

  return new;
end;
$$;

drop trigger if exists orders_guard_update on public.orders;
create trigger orders_guard_update
  before update on public.orders
  for each row execute function public.guard_order_update();

create or replace function public.guard_product_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Not allowed';
  end if;

  if new.image_path !~ '^[0-9]+\.(png|jpg|webp)$' then
    raise exception 'Invalid image path';
  end if;

  if new.id is distinct from old.id
     or new.name is distinct from old.name
     or new.price_cents is distinct from old.price_cents
     or new.category is distinct from old.category
     or new.description is distinct from old.description
     or new.active is distinct from old.active
     or new.sort_order is distinct from old.sort_order then
    raise exception 'Only the product image can be updated';
  end if;

  return new;
end;
$$;

drop trigger if exists products_guard_update on public.products;
create trigger products_guard_update
  before update on public.products
  for each row execute function public.guard_product_update();

alter table public.products enable row level security;
alter table public.admin_users enable row level security;
alter table public.orders enable row level security;

do $$
declare
  r record;
begin
  for r in
    select policyname, tablename
    from pg_policies
    where schemaname = 'public'
      and tablename in ('products', 'admin_users', 'orders')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy products_public_read
  on public.products
  for select
  to anon, authenticated
  using (active = true);

create policy products_admin_read
  on public.products
  for select
  to authenticated
  using (public.is_admin());

create policy products_admin_update
  on public.products
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy admin_users_read_self
  on public.admin_users
  for select
  to authenticated
  using (user_id = auth.uid());

create policy orders_read_own_or_admin
  on public.orders
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy orders_admin_update
  on public.orders
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke all on table public.products from anon, authenticated;
revoke all on table public.admin_users from anon, authenticated;
revoke all on table public.orders from anon, authenticated;

grant select on table public.products to anon, authenticated;
grant update on table public.products to authenticated;
grant select on table public.admin_users to authenticated;
grant select, update on table public.orders to authenticated;

revoke all on function public.is_admin() from public;
revoke all on function public.place_order(text, jsonb, jsonb, text) from public;
revoke all on function public.track_order(text) from public;
revoke all on function public.guard_order_update() from public;
revoke all on function public.guard_product_update() from public;

grant execute on function public.is_admin() to authenticated;
grant execute on function public.place_order(text, jsonb, jsonb, text) to authenticated;
grant execute on function public.track_order(text) to anon, authenticated;

insert into public.products (id, name, price_cents, category, description, image_path, active, sort_order)
values
  (0, 'Cotton everyday tee', 1400, 'Fashion', 'Soft cotton with an easy, relaxed fit.', '0.png', true, 0),
  (1, 'Canvas tote', 1800, 'Fashion', 'A roomy carryall for market days.', '1.webp', true, 1),
  (2, 'Classic watch', 3600, 'Fashion', 'A simple everyday timepiece.', '2.webp', true, 2),
  (3, 'Leather sandals', 2200, 'Fashion', 'Light sandals for warm afternoons.', '3.webp', true, 3),
  (4, 'Summer dress', 3200, 'Fashion', 'A breezy dress for sunny days.', '4.jpg', true, 4),
  (5, 'Wireless headphones', 4800, 'Electronics', 'Over-ear listening for study and travel.', '5.jpg', true, 5),
  (6, 'Bluetooth speaker', 2900, 'Electronics', 'Compact sound for your desk.', '6.webp', true, 6),
  (7, 'Wireless mouse', 1200, 'Electronics', 'A compact mouse for daily work.', '7.webp', true, 7),
  (8, 'Power bank', 2400, 'Electronics', 'Portable charging for days away from home.', '8.jpg', true, 8),
  (9, 'Charging cable', 600, 'Electronics', 'A spare cable for your desk or bag.', '9.webp', true, 9),
  (10, 'Basmati rice', 800, 'Food', 'A 2 kg bag of fragrant rice for bariis.', '10.jpg', true, 10),
  (11, 'Cooking oil', 500, 'Food', 'A pantry staple for frying and sautéing.', '11.jpg', true, 11),
  (12, 'Fresh bananas', 300, 'Food', 'One bunch of ripe bananas.', '12.jpg', true, 12),
  (13, 'Fresh mangoes', 400, 'Food', 'Sweet mangoes for juice or a snack.', '13.png', true, 13),
  (14, 'Milk', 200, 'Food', 'One litre of milk for shaah or breakfast.', '14.jpg', true, 14)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

do $$
declare
  r record;
begin
  for r in
    select policyname
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname like 'product_images_%'
  loop
    execute format('drop policy %I on storage.objects', r.policyname);
  end loop;
end $$;

create policy product_images_public_read
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'product-images');

create policy product_images_admin_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'product-images'
    and public.is_admin()
  );

create policy product_images_admin_update
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'product-images' and public.is_admin())
  with check (bucket_id = 'product-images' and public.is_admin());

create policy product_images_admin_delete
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'product-images' and public.is_admin());
