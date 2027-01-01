create or replace function public.guard_product_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.is_admin() is not true then
    raise exception 'Not allowed';
  end if;
  if new.image_path is distinct from old.image_path and
     coalesce(new.image_path, '') !~ '^[0-9]+\.(png|jpg|webp)$' then
    raise exception 'Invalid image path';
  end if;
  if new.price_cents is distinct from old.price_cents and
     coalesce(new.price_cents,0) not between 1 and 9999999 then
    raise exception 'Enter a price from $0.01 to $99,999.99';
  end if;
  if (to_jsonb(new) - 'price_cents' - 'image_path') is distinct from
     (to_jsonb(old) - 'price_cents' - 'image_path') then
    raise exception 'Only the product price and image can be updated';
  end if;
  return new;
end;
$$;
