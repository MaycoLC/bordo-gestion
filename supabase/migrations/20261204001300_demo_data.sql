-- =============================================================================
-- 1300 · Datos de DEMOSTRACIÓN
-- -----------------------------------------------------------------------------
-- Se cargan SOLO en organizaciones nuevas marcadas is_demo = true, creadas a
-- pedido del usuario con create_demo_organization(). Nunca se mezclan con
-- una organización real. delete_demo_organization() borra todo el contenido
-- de una organización demo (y se niega a borrar una real).
-- Nombres, CUIT, emails (@example.com, dominio reservado) y códigos de barras
-- (prefijo GS1 "20", de uso interno) son ficticios.
-- =============================================================================

create or replace function private.load_demo_data(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cc uuid; v_norte uuid; v_sur uuid;
  v_dep1 uuid; v_depn uuid; v_deps uuid; v_cl uuid;
  v_un uuid; v_kg uuid; v_lt uuid; v_cj uuid;
  v_cat jsonb := '{}'::jsonb;
  v_brand jsonb := '{}'::jsonb;
  v_id uuid;
  v_prod record;
  v_variant uuid;
  v_sup uuid[];
  v_cus uuid[];
  v_whs uuid[];
  v_po uuid;
  v_so uuid;
  v_day int;
  v_n int;
  v_i int;
  v_qty numeric;
  v_wh uuid;
  v_onhand numeric;
  v_mov public.inventory_movements;
  v_item uuid;
  v_receipt uuid;
  v_cat_income uuid; v_cat_rent uuid; v_cat_salary uuid; v_cat_services uuid; v_cat_freight uuid;
begin
  perform setseed(0.42);

  -- Sucursales y depósitos -----------------------------------------------------
  select id into v_cc from public.branches where organization_id = p_org and code = 'CC';
  update public.branches set address = 'Av. Siempre Viva 100', city = 'Córdoba', province = 'Córdoba'
   where id = v_cc;
  insert into public.branches (organization_id, name, code, address, city, province)
  values (p_org, 'Sucursal Norte', 'NOR', 'Calle Ficticia 2300', 'San Miguel de Tucumán', 'Tucumán')
  returning id into v_norte;
  insert into public.branches (organization_id, name, code, address, city, province)
  values (p_org, 'Sucursal Sur', 'SUR', 'Ruta Imaginaria km 12', 'Neuquén', 'Neuquén')
  returning id into v_sur;

  select id into v_dep1 from public.warehouses where organization_id = p_org and code = 'DEP1';
  insert into public.warehouses (organization_id, branch_id, name, code)
  values (p_org, v_cc, 'Centro logístico', 'CL') returning id into v_cl;
  insert into public.warehouses (organization_id, branch_id, name, code)
  values (p_org, v_norte, 'Depósito Norte', 'DEPN') returning id into v_depn;
  insert into public.warehouses (organization_id, branch_id, name, code)
  values (p_org, v_sur, 'Depósito Sur', 'DEPS') returning id into v_deps;
  v_whs := array[v_dep1, v_depn, v_deps];

  insert into public.warehouse_locations (organization_id, warehouse_id, code, sector, aisle, shelf, level) values
    (p_org, v_dep1, 'A-01-01', 'Secos', 'A', '01', '1'),
    (p_org, v_dep1, 'A-01-02', 'Secos', 'A', '01', '2'),
    (p_org, v_dep1, 'B-02-01', 'Bebidas', 'B', '02', '1'),
    (p_org, v_dep1, 'C-01-01', 'Limpieza', 'C', '01', '1'),
    (p_org, v_cl, 'R1-P1', 'Recepción', 'R1', 'P1', '1'),
    (p_org, v_cl, 'R1-P2', 'Recepción', 'R1', 'P2', '1');

  select id into v_un from public.units_of_measure where organization_id = p_org and code = 'UN';
  select id into v_kg from public.units_of_measure where organization_id = p_org and code = 'KG';
  select id into v_lt from public.units_of_measure where organization_id = p_org and code = 'LT';
  select id into v_cj from public.units_of_measure where organization_id = p_org and code = 'CJ';

  -- Categorías y marcas -------------------------------------------------------
  insert into public.product_categories (organization_id, name) values (p_org, 'Almacén') returning id into v_id;
  v_cat := v_cat || jsonb_build_object('almacen', v_id);
  insert into public.product_categories (organization_id, parent_id, name) values (p_org, v_id, 'Secos') returning id into v_id;
  v_cat := v_cat || jsonb_build_object('secos', v_id);
  insert into public.product_categories (organization_id, parent_id, name)
  values (p_org, (v_cat ->> 'almacen')::uuid, 'Conservas') returning id into v_id;
  v_cat := v_cat || jsonb_build_object('conservas', v_id);
  insert into public.product_categories (organization_id, name) values (p_org, 'Bebidas') returning id into v_id;
  v_cat := v_cat || jsonb_build_object('bebidas', v_id);
  insert into public.product_categories (organization_id, parent_id, name) values (p_org, v_id, 'Sin alcohol') returning id into v_id;
  v_cat := v_cat || jsonb_build_object('sin_alcohol', v_id);
  insert into public.product_categories (organization_id, name) values (p_org, 'Limpieza') returning id into v_id;
  v_cat := v_cat || jsonb_build_object('limpieza', v_id);
  insert into public.product_categories (organization_id, name) values (p_org, 'Ferretería') returning id into v_id;
  v_cat := v_cat || jsonb_build_object('ferreteria', v_id);

  insert into public.brands (organization_id, name) values (p_org, 'Campo Claro') returning id into v_id;
  v_brand := v_brand || jsonb_build_object('campo', v_id);
  insert into public.brands (organization_id, name) values (p_org, 'Río Manso') returning id into v_id;
  v_brand := v_brand || jsonb_build_object('rio', v_id);
  insert into public.brands (organization_id, name) values (p_org, 'Brillo Total') returning id into v_id;
  v_brand := v_brand || jsonb_build_object('brillo', v_id);
  insert into public.brands (organization_id, name) values (p_org, 'Ferro Andino') returning id into v_id;
  v_brand := v_brand || jsonb_build_object('ferro', v_id);

  -- Productos -----------------------------------------------------------------
  insert into public.products (organization_id, sku, barcode, name, description, category_id, brand_id, unit_id,
                               cost_price, sale_price, min_stock, max_stock, track_expiry)
  select p_org, x.sku, x.barcode, x.name, x.descr, (v_cat ->> x.cat)::uuid, (v_brand ->> x.brand)::uuid,
         case x.unit when 'KG' then v_kg when 'LT' then v_lt when 'CJ' then v_cj else v_un end,
         x.cost, x.price, x.min_stock, x.max_stock, x.expiry
  from (values
    ('ALM-001', '2000000000011', 'Arroz largo fino 1 kg', 'Paquete de 1 kg.', 'secos', 'campo', 'UN', 900, 1450, 60, 400, true),
    ('ALM-002', '2000000000028', 'Fideos tirabuzón 500 g', 'Pasta seca de sémola.', 'secos', 'campo', 'UN', 520, 890, 80, 500, true),
    ('ALM-003', '2000000000035', 'Harina 000 1 kg', null, 'secos', 'campo', 'UN', 480, 790, 100, 600, true),
    ('ALM-004', '2000000000042', 'Azúcar común 1 kg', null, 'secos', 'campo', 'UN', 760, 1190, 80, 500, false),
    ('ALM-005', '2000000000059', 'Yerba mate 1 kg', 'Con palo, molienda tradicional.', 'secos', 'rio', 'UN', 2900, 4300, 50, 300, false),
    ('ALM-006', '2000000000066', 'Lentejas 400 g', null, 'secos', 'rio', 'UN', 650, 1100, 40, 250, true),
    ('ALM-007', '2000000000073', 'Polenta instantánea 500 g', null, 'secos', 'campo', 'UN', 410, 720, 40, 250, true),
    ('CON-001', '2000000000080', 'Tomate triturado 520 g', 'Lata.', 'conservas', 'rio', 'UN', 590, 980, 60, 400, true),
    ('CON-002', '2000000000097', 'Arvejas en lata 350 g', null, 'conservas', 'rio', 'UN', 450, 790, 40, 300, true),
    ('CON-003', '2000000000103', 'Atún al natural 170 g', null, 'conservas', 'rio', 'UN', 1500, 2390, 30, 200, true),
    ('CON-004', '2000000000110', 'Duraznos en almíbar 820 g', null, 'conservas', 'campo', 'UN', 1700, 2690, 20, 150, true),
    ('BEB-001', '2000000000127', 'Agua mineral 2 L', 'Sin gas.', 'sin_alcohol', 'rio', 'UN', 380, 690, 120, 800, true),
    ('BEB-002', '2000000000134', 'Agua saborizada pomelo 1,5 L', null, 'sin_alcohol', 'rio', 'UN', 520, 950, 80, 500, true),
    ('BEB-003', '2000000000141', 'Jugo de naranja 1 L', 'Exprimido, refrigerar una vez abierto.', 'sin_alcohol', 'campo', 'UN', 890, 1490, 50, 300, true),
    ('BEB-004', '2000000000158', 'Soda en sifón 2 L', null, 'sin_alcohol', 'rio', 'UN', 300, 560, 60, 400, false),
    ('BEB-005', '2000000000165', 'Gaseosa cola 2,25 L', null, 'sin_alcohol', 'rio', 'UN', 1100, 1890, 100, 600, true),
    ('LIM-001', '2000000000172', 'Lavandina 1 L', null, 'limpieza', 'brillo', 'UN', 350, 650, 60, 400, false),
    ('LIM-002', '2000000000189', 'Detergente 750 ml', null, 'limpieza', 'brillo', 'UN', 690, 1190, 50, 300, false),
    ('LIM-003', '2000000000196', 'Limpiador de pisos 900 ml', 'Aroma lavanda.', 'limpieza', 'brillo', 'UN', 740, 1290, 40, 250, false),
    ('LIM-004', '2000000000202', 'Esponja doble uso x3', null, 'limpieza', 'brillo', 'UN', 420, 790, 40, 250, false),
    ('LIM-005', '2000000000219', 'Bolsas de residuos x30', null, 'limpieza', 'brillo', 'UN', 560, 990, 40, 250, false),
    ('FER-001', '2000000000226', 'Tornillo autoperforante 8x1" x100', null, 'ferreteria', 'ferro', 'CJ', 2100, 3600, 15, 100, false),
    ('FER-002', '2000000000233', 'Cinta aisladora 20 m', null, 'ferreteria', 'ferro', 'UN', 450, 890, 30, 200, false),
    ('FER-003', '2000000000240', 'Guantes de trabajo', 'Talles S a XL.', 'ferreteria', 'ferro', 'UN', 1300, 2390, 20, 150, false),
    ('FER-004', '2000000000257', 'Lámpara LED 9 W', 'Luz fría, rosca E27.', 'ferreteria', 'ferro', 'UN', 900, 1690, 40, 250, false),
    ('FER-005', '2000000000264', 'Pintura látex interior 4 L', null, 'ferreteria', 'ferro', 'LT', 9800, 15900, 8, 60, false),
    ('FER-006', '2000000000271', 'Pinceleta N.º 20', null, 'ferreteria', 'ferro', 'UN', 1400, 2490, 10, 80, false),
    ('ALM-008', '2000000000288', 'Aceite de girasol 1,5 L', null, 'secos', 'campo', 'UN', 1800, 2890, 60, 300, false)
  ) as x(sku, barcode, name, descr, cat, brand, unit, cost, price, min_stock, max_stock, expiry);

  -- Variantes de talle para guantes
  select id into v_id from public.products where organization_id = p_org and sku = 'FER-003';
  update public.product_variants set name = 'Talle M' where product_id = v_id and is_default;
  insert into public.product_variants (organization_id, product_id, sku, name, attributes) values
    (p_org, v_id, 'FER-003-L', 'Talle L', '{"talle": "L"}'),
    (p_org, v_id, 'FER-003-XL', 'Talle XL', '{"talle": "XL"}');

  -- Proveedores ----------------------------------------------------------------
  insert into public.suppliers (organization_id, name, legal_name, tax_id, email, phone, contact_name, city, payment_terms, lead_time_days)
  values
    (p_org, 'Molinos del Litoral (demo)', 'Molinos del Litoral S.A.', '30-00000001-0', 'ventas@molinos.example.com', '0341 000-0001', 'Laura Pereyra', 'Rosario', '30 días', 5),
    (p_org, 'Aguas del Sur (demo)', 'Aguas del Sur S.R.L.', '30-00000002-0', 'pedidos@aguassur.example.com', '0299 000-0002', 'Martín Ojeda', 'Neuquén', '15 días', 4),
    (p_org, 'Química Hogar (demo)', 'Química Hogar S.A.', '30-00000003-0', 'comercial@quimicahogar.example.com', '011 0000-0003', 'Sofía Benítez', 'Avellaneda', 'Contado', 3),
    (p_org, 'Herrajes Centro (demo)', 'Herrajes Centro S.A.', '30-00000004-0', 'info@herrajes.example.com', '0351 000-0004', 'Diego Funes', 'Córdoba', '30 días', 7),
    (p_org, 'Conservas Andinas (demo)', 'Conservas Andinas S.A.', '30-00000005-0', 'ventas@conservas.example.com', '0261 000-0005', 'Paula Godoy', 'Mendoza', '45 días', 10);
  select array_agg(id order by name) into v_sup from public.suppliers where organization_id = p_org;

  insert into public.supplier_products (organization_id, supplier_id, variant_id, cost_price, lead_time_days, is_preferred)
  select p_org,
         case when p.sku like 'ALM%' then v_sup[4]
              when p.sku like 'BEB%' then v_sup[1]
              when p.sku like 'LIM%' then v_sup[5]
              when p.sku like 'FER%' then v_sup[3]
              else v_sup[2] end,
         v.id, p.cost_price, 5, true
  from public.products p join public.product_variants v on v.product_id = p.id
  where p.organization_id = p_org;

  -- Clientes -------------------------------------------------------------------
  insert into public.customers (organization_id, kind, name, tax_id, email, phone, city, province, status, segment)
  values
    (p_org, 'company', 'Almacén La Esquina (demo)', '30-00000011-0', 'compras@laesquina.example.com', '0351 000-1001', 'Córdoba', 'Córdoba', 'active', 'Minorista'),
    (p_org, 'company', 'Autoservicio El Trébol (demo)', '30-00000012-0', 'admin@eltrebol.example.com', '0351 000-1002', 'Villa María', 'Córdoba', 'active', 'Minorista'),
    (p_org, 'company', 'Supermercado Plaza (demo)', '30-00000013-0', 'proveedores@plaza.example.com', '0381 000-1003', 'San Miguel de Tucumán', 'Tucumán', 'active', 'Mayorista'),
    (p_org, 'company', 'Kiosco Central (demo)', null, 'kiosco@central.example.com', '0299 000-1004', 'Neuquén', 'Neuquén', 'active', 'Minorista'),
    (p_org, 'company', 'Ferretería Don Pedro (demo)', '30-00000015-0', 'ventas@donpedro.example.com', '0351 000-1005', 'Río Cuarto', 'Córdoba', 'active', 'Ferretería'),
    (p_org, 'company', 'Hotel Los Álamos (demo)', '30-00000016-0', 'compras@losalamos.example.com', '0294 000-1006', 'Bariloche', 'Río Negro', 'active', 'Hotelería'),
    (p_org, 'company', 'Restaurante Fogón (demo)', '30-00000017-0', 'pedidos@fogon.example.com', '0351 000-1007', 'Córdoba', 'Córdoba', 'active', 'Gastronomía'),
    (p_org, 'company', 'Distribuidora Andes (demo)', '30-00000018-0', 'compras@andes.example.com', '0261 000-1008', 'Mendoza', 'Mendoza', 'active', 'Mayorista'),
    (p_org, 'person', 'Carla Méndez (demo)', null, 'carla.mendez@example.com', '0351 000-1009', 'Córdoba', 'Córdoba', 'active', 'Consumidor final'),
    (p_org, 'person', 'Julián Sosa (demo)', null, 'julian.sosa@example.com', '0381 000-1010', 'Yerba Buena', 'Tucumán', 'active', 'Consumidor final'),
    (p_org, 'company', 'Club Social Unión (demo)', '30-00000021-0', 'tesoreria@union.example.com', '0299 000-1011', 'Cipolletti', 'Río Negro', 'lead', 'Institucional'),
    (p_org, 'company', 'Escuela Técnica 3 (demo)', '30-00000022-0', 'cooperadora@et3.example.com', '0351 000-1012', 'Córdoba', 'Córdoba', 'lead', 'Institucional');
  select array_agg(id order by name) into v_cus from public.customers where organization_id = p_org and status = 'active';

  insert into public.customer_contacts (organization_id, customer_id, name, role, email, phone, is_primary)
  select p_org, c.id, 'Contacto de ' || split_part(c.name, ' (', 1), 'Compras', c.email, c.phone, true
  from public.customers c where c.organization_id = p_org;

  insert into public.customer_interactions (organization_id, customer_id, kind, subject, body, due_at, completed_at, created_at)
  select p_org, c.id, 'call', 'Llamada de seguimiento', 'Consultó por condiciones para pedidos mensuales.',
         now() + interval '3 days', null, now() - interval '2 days'
  from public.customers c where c.organization_id = p_org and c.status = 'lead';
  insert into public.customer_interactions (organization_id, customer_id, kind, subject, body, completed_at, created_at)
  select p_org, c.id, 'meeting', 'Visita comercial', 'Se presentó la lista de precios vigente.', now() - interval '10 days', now() - interval '10 days'
  from public.customers c where c.organization_id = p_org and c.segment = 'Mayorista';

  -- Stock inicial (hace 95 días) ---------------------------------------------
  for v_prod in
    select v.id as variant_id, p.cost_price, p.max_stock, p.track_expiry, p.sku
    from public.product_variants v join public.products p on p.id = v.product_id
    where p.organization_id = p_org
  loop
    foreach v_wh in array v_whs loop
      v_qty := round((coalesce(v_prod.max_stock, 100) * case when v_wh = v_dep1 then 0.8 else 0.35 end)
                     * (0.7 + random() * 0.3));
      if v_qty > 0 then
        perform private.post_movement(p_org, v_prod.variant_id, v_wh, 'initial', v_qty, v_prod.cost_price,
          case when v_wh = v_dep1 then (select id from public.warehouse_locations
                                         where warehouse_id = v_dep1 order by code limit 1) end,
          case when v_prod.track_expiry then 'L' || to_char(current_date - 95, 'YYMM') end,
          case when v_prod.track_expiry then current_date + (20 + floor(random() * 300))::int end,
          'Stock inicial (demo)', 'demo', null,
          'demo:init:' || v_prod.variant_id || ':' || v_wh, now() - interval '95 days');
      end if;
    end loop;
  end loop;

  -- Ventas de los últimos 90 días ----------------------------------------------
  for v_day in reverse 90..1 loop
    v_n := 1 + floor(random() * 3)::int;
    for v_i in 1..v_n loop
      v_wh := v_whs[1 + floor(random() * 3)::int];
      insert into public.sales_orders (organization_id, customer_id, warehouse_id, status, order_date, created_at)
      values (p_org, v_cus[1 + floor(random() * array_length(v_cus, 1))::int], v_wh, 'quote',
              current_date - v_day, now() - make_interval(days => v_day))
      returning id into v_so;

      for v_prod in
        select v.id as variant_id from public.product_variants v
        join public.products p on p.id = v.product_id
        where p.organization_id = p_org and v.is_default
        order by random() limit 1 + floor(random() * 4)::int
      loop
        select coalesce(on_hand, 0) into v_onhand from public.inventory_balances
        where variant_id = v_prod.variant_id and warehouse_id = v_wh;
        v_qty := least(coalesce(v_onhand, 0), 2 + floor(random() * 10));
        continue when v_qty <= 0;
        insert into public.sales_order_items (organization_id, sales_order_id, variant_id, quantity)
        values (p_org, v_so, v_prod.variant_id, v_qty)
        returning id into v_item;
        v_mov := private.post_movement(p_org, v_prod.variant_id, v_wh, 'sale_shipment', -v_qty, null, null,
          null, null, 'Entrega (demo)', 'sales_order', v_so, 'demo:ship:' || v_item,
          now() - make_interval(days => v_day));
        perform set_config('app.doc_write', 'on', true);
        update public.sales_order_items set quantity_shipped = v_qty, unit_cost = v_mov.unit_cost where id = v_item;
        perform set_config('app.doc_write', 'off', true);
      end loop;

      perform set_config('app.doc_write', 'on', true);
      if exists (select 1 from public.sales_order_items where sales_order_id = v_so) then
        update public.sales_orders
           set status = 'shipped', confirmed_at = now() - make_interval(days => v_day),
               shipped_at = now() - make_interval(days => v_day)
         where id = v_so;
      else
        delete from public.sales_orders where id = v_so;
      end if;
      perform set_config('app.doc_write', 'off', true);
    end loop;

    -- Reposición cada 30 días: orden de compra recibida
    if v_day in (60, 30) then
      insert into public.purchase_orders (organization_id, supplier_id, warehouse_id, status, order_date, created_at)
      values (p_org, v_sup[4], v_dep1, 'draft', current_date - v_day - 5, now() - make_interval(days => v_day + 5))
      returning id into v_po;
      insert into public.purchase_order_items (organization_id, purchase_order_id, variant_id, quantity, unit_cost)
      select p_org, v_po, v.id, round(coalesce(p.max_stock, 100) * 0.5), p.cost_price
      from public.products p join public.product_variants v on v.product_id = p.id and v.is_default
      where p.organization_id = p_org and p.sku like 'ALM%';

      perform set_config('app.doc_write', 'on', true);
      update public.purchase_orders set status = 'received', ordered_at = now() - make_interval(days => v_day + 5)
       where id = v_po;
      insert into public.purchase_receipts (organization_id, purchase_order_id, warehouse_id, idempotency_key, received_at)
      values (p_org, v_po, v_dep1, 'demo:receipt:' || v_po, now() - make_interval(days => v_day))
      returning id into v_receipt;
      for v_prod in select * from public.purchase_order_items where purchase_order_id = v_po loop
        insert into public.purchase_receipt_items (organization_id, receipt_id, purchase_order_item_id, variant_id, quantity, unit_cost)
        values (p_org, v_receipt, v_prod.id, v_prod.variant_id, v_prod.quantity, v_prod.unit_cost);
        perform private.post_movement(p_org, v_prod.variant_id, v_dep1, 'purchase_receipt', v_prod.quantity,
          v_prod.unit_cost, null, 'L' || to_char(current_date - v_day, 'YYMM'),
          current_date - v_day + 240, 'Recepción (demo)', 'purchase_receipt', v_receipt,
          'demo:receipt:' || v_receipt || ':' || v_prod.id, now() - make_interval(days => v_day));
        update public.purchase_order_items set quantity_received = quantity where id = v_prod.id;
      end loop;
      perform set_config('app.doc_write', 'off', true);
    end if;
  end loop;

  -- Compras abiertas: una emitida y una en cotización ------------------------
  insert into public.purchase_orders (organization_id, supplier_id, warehouse_id, status, order_date, expected_date, notes)
  values (p_org, v_sup[1], v_dep1, 'draft', current_date - 2, current_date + 3, 'Reposición de bebidas (demo).')
  returning id into v_po;
  insert into public.purchase_order_items (organization_id, purchase_order_id, variant_id, quantity, unit_cost)
  select p_org, v_po, v.id, 120, p.cost_price
  from public.products p join public.product_variants v on v.product_id = p.id and v.is_default
  where p.organization_id = p_org and p.sku like 'BEB%';
  perform public.set_purchase_order_status(v_po, 'ordered');

  insert into public.purchase_orders (organization_id, supplier_id, warehouse_id, status, notes)
  values (p_org, v_sup[3], v_cl, 'quote_requested', 'Pedido de cotización de ferretería (demo).')
  returning id into v_po;
  insert into public.purchase_order_items (organization_id, purchase_order_id, variant_id, quantity, unit_cost)
  select p_org, v_po, v.id, 30, p.cost_price
  from public.products p join public.product_variants v on v.product_id = p.id and v.is_default
  where p.organization_id = p_org and p.sku in ('FER-001', 'FER-004', 'FER-005');

  -- Pedidos pendientes y presupuestos ------------------------------------------
  for v_i in 1..3 loop
    insert into public.sales_orders (organization_id, customer_id, warehouse_id, notes)
    values (p_org, v_cus[v_i], v_dep1, 'Pedido pendiente de entrega (demo).')
    returning id into v_so;
    insert into public.sales_order_items (organization_id, sales_order_id, variant_id, quantity)
    select p_org, v_so, v.id, 5
    from public.products p join public.product_variants v on v.product_id = p.id and v.is_default
    join public.inventory_balances b on b.variant_id = v.id and b.warehouse_id = v_dep1 and b.available >= 5
    where p.organization_id = p_org
    order by random() limit 3;
    if exists (select 1 from public.sales_order_items where sales_order_id = v_so) then
      perform public.confirm_sales_order(v_so);
    end if;
  end loop;
  for v_i in 4..5 loop
    insert into public.sales_orders (organization_id, customer_id, warehouse_id, valid_until, notes)
    values (p_org, v_cus[v_i], v_depn, current_date + 15, 'Presupuesto (demo).')
    returning id into v_so;
    insert into public.sales_order_items (organization_id, sales_order_id, variant_id, quantity)
    select p_org, v_so, v.id, 10
    from public.products p join public.product_variants v on v.product_id = p.id and v.is_default
    where p.organization_id = p_org order by random() limit 2;
  end loop;

  -- Transferencia en tránsito -------------------------------------------------
  perform public.dispatch_stock_transfer((public.create_stock_transfer(
    p_org, v_dep1, v_deps,
    (select jsonb_agg(jsonb_build_object('variant_id', v.id, 'quantity', 10))
       from public.products p join public.product_variants v on v.product_id = p.id and v.is_default
      where p.organization_id = p_org and p.sku in ('ALM-001', 'ALM-005', 'LIM-001')),
    'demo:transfer:' || p_org, 'Reabastecimiento Sucursal Sur (demo).')).id);

  -- Finanzas: ingresos por ventas y gastos mensuales ---------------------------
  select id into v_cat_income from public.finance_categories where organization_id = p_org and name = 'Ventas';
  select id into v_cat_rent from public.finance_categories where organization_id = p_org and name = 'Alquiler';
  select id into v_cat_salary from public.finance_categories where organization_id = p_org and name = 'Sueldos y cargas';
  select id into v_cat_services from public.finance_categories where organization_id = p_org and name = 'Servicios';
  select id into v_cat_freight from public.finance_categories where organization_id = p_org and name = 'Logística y fletes';

  insert into public.finance_transactions (organization_id, branch_id, category_id, kind, amount, occurred_on, description, payment_method, reference_type, reference_id)
  select p_org, v_cc, v_cat_income, 'income', so.total, so.order_date, 'Cobro ' || so.number || ' (demo)', 'transfer', 'sales_order', so.id
  from public.sales_orders so where so.organization_id = p_org and so.status = 'shipped' and so.total > 0;

  for v_i in 0..2 loop
    insert into public.finance_transactions (organization_id, branch_id, category_id, kind, amount, occurred_on, description, payment_method) values
      (p_org, v_cc, v_cat_rent, 'expense', 850000, (date_trunc('month', current_date) - make_interval(months => v_i))::date + 4, 'Alquiler del depósito (demo)', 'transfer'),
      (p_org, v_cc, v_cat_salary, 'expense', 3200000, (date_trunc('month', current_date) - make_interval(months => v_i))::date + 1, 'Sueldos del mes (demo)', 'transfer'),
      (p_org, v_cc, v_cat_services, 'expense', 180000 + v_i * 12000, (date_trunc('month', current_date) - make_interval(months => v_i))::date + 9, 'Energía y conectividad (demo)', 'card'),
      (p_org, v_cc, v_cat_freight, 'expense', 240000, (date_trunc('month', current_date) - make_interval(months => v_i))::date + 14, 'Fletes a sucursales (demo)', 'transfer');
  end loop;
  delete from public.finance_transactions where organization_id = p_org and occurred_on > current_date;

  perform private.notify(p_org, 'info', 'info', 'Organización de demostración',
    'Todos los datos de esta organización son ficticios. Podés borrarla desde Configuración.',
    '/configuracion', 'dashboard.view', null, null, null, 'demo_welcome');
end;
$$;

create or replace function public.create_demo_organization()
returns public.organizations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org public.organizations;
begin
  v_org := public.create_organization('Distribuidora Ejemplo (DEMO)', 'Datos ficticios de demostración', null,
                                      'ARS', 'America/Argentina/Buenos_Aires', true);
  perform private.load_demo_data(v_org.id);
  return v_org;
end;
$$;

create or replace function public.delete_demo_organization(p_organization_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_demo boolean;
begin
  select is_demo into v_is_demo from public.organizations where id = p_organization_id;
  if v_is_demo is null then
    perform private.fail('not_found', 'La organización no existe.');
  end if;
  if not v_is_demo then
    perform private.fail('not_demo', 'Solo se pueden borrar organizaciones de demostración.');
  end if;
  perform private.require_permission(p_organization_id, 'settings.manage');

  perform set_config('app.purge_org', 'on', true);
  delete from public.organizations where id = p_organization_id;
  perform set_config('app.purge_org', 'off', true);
end;
$$;

revoke execute on function public.create_demo_organization() from public, anon;
revoke execute on function public.delete_demo_organization(uuid) from public, anon;
grant execute on function public.create_demo_organization() to authenticated;
grant execute on function public.delete_demo_organization(uuid) to authenticated;
