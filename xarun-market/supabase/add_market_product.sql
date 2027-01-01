create or replace function public.add_market_product(p_name text,p_category text,p_price_cents integer,p_description text,p_image_path text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  new_id integer;
  position_no integer;
  clean_name text := regexp_replace(btrim(p_name), '[[:space:]]+', ' ', 'g');
begin
  if auth.uid() is null or public.is_admin() is not true then
    raise exception 'Admin access required';
  end if;
  if coalesce(length(clean_name),0) not between 1 and 100
     or coalesce(length(btrim(p_description)),0) not between 1 and 600
     or coalesce(p_price_cents,0) not between 1 and 9999999
     or coalesce(p_category,'') not in ('Fashion','Electronics','Food') then
    raise exception 'Check the product details';
  end if;
  if p_image_path !~ '^[0-9]{20,42}\.(png|jpg|webp)$' or not exists (
    select 1 from storage.objects where bucket_id='product-images' and name=p_image_path and owner_id=auth.uid()::text
  ) then raise exception 'Upload a valid product photo first'; end if;
  lock table public.products in share row exclusive mode;
  if exists(select 1 from public.products where lower(regexp_replace(btrim(name), '[[:space:]]+', ' ', 'g'))=lower(clean_name)) then
    raise exception 'A product with this name already exists';
  end if;
  select coalesce(max(id),-1)+1,coalesce(max(sort_order),0)+1 into new_id,position_no from public.products;
  insert into public.products(id,name,category,price_cents,description,image_path,active,sort_order)
  values(new_id,clean_name,p_category,p_price_cents,btrim(p_description),p_image_path,true,position_no);
  return new_id;
end;
$$;
revoke all on function public.add_market_product(text,text,integer,text,text) from public,anon;
grant execute on function public.add_market_product(text,text,integer,text,text) to authenticated;
