process.env.NODE_ENV = 'test';
import assert from 'node:assert/strict';
import test from 'node:test';
import { menuService } from './menuService';
import type { ProductoMenu } from '../types';

// Mock localStorage for node.js test environment
if (typeof global.localStorage === 'undefined') {
  const store: Record<string, string> = {};
  global.localStorage = {
    getItem: (key: string) => store[key] || null,
    setItem: (key: string, value: string) => { store[key] = value; },
    removeItem: (key: string) => { delete store[key]; },
    clear: () => { for (const k in store) delete store[k]; },
    length: 0,
    key: (index: number) => Object.keys(store)[index] || null
  };
}

test('menuService list recupera los datos desde localStorage si el cache existe', async () => {
  const dummyMenu: ProductoMenu[] = [{
    id_producto: 'prod_test_cache',
    nombre: 'Plato Caché',
    precio_venta: 1200,
    categoria: 'Platos',
    activo: true,
    imagen: '/test.jpg'
  }];

  localStorage.setItem('el_patron_cache_menu', JSON.stringify(dummyMenu));

  const list = await menuService.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].id_producto, 'prod_test_cache');
  assert.equal(list[0].nombre, 'Plato Caché');

  localStorage.removeItem('el_patron_cache_menu');
});

test('deduplicateMenuProducts consolida platos duplicados conservando activo: true y la imagen real', async () => {
  const { deduplicateMenuProducts } = await import('./menuService');

  const duplicates: ProductoMenu[] = [
    {
      id_producto: 'prod_pera_asada_con_queso_azul_nueces_y_miel_sobre_verdes',
      nombre: 'Pera asada con queso azul, nueces y miel sobre verdes',
      precio_venta: 12000,
      categoria: 'Entradas Criollas',
      activo: false,
      imagen: '/logo-el-patron.jpeg?v=5'
    },
    {
      id_producto: 'prod_ent_peras_quesoazul',
      nombre: 'Pera asada con queso azul, nueces y miel sobre verdes',
      precio_venta: 12000,
      categoria: 'Entradas Criollas',
      activo: true,
      imagen: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ...'
    }
  ];

  const deduped = deduplicateMenuProducts(duplicates);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].id_producto, 'prod_ent_peras_quesoazul');
  assert.equal(deduped[0].activo, true);
  assert.match(deduped[0].imagen || '', /^data:image/);
});

test('menuService list asigna activo: true a filas sin estado explicito', async () => {
  const dummyMenu: any[] = [{
    id_producto: 'prod_sin_estado',
    nombre: 'Plato Nuevo Importado',
    precio_venta: 5000,
    categoria: 'Entradas Criollas'
  }];

  localStorage.setItem('el_patron_cache_menu', JSON.stringify(dummyMenu));
  const list = await menuService.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].activo, true);

  localStorage.removeItem('el_patron_cache_menu');
});

test('menuService update preserva stock_actual, stock_minimo y controla_stock', async () => {
  const dummyItem: ProductoMenu = {
    id_producto: 'prod_vino_test',
    nombre: 'Malbec Reserva Test',
    precio_venta: 15000,
    categoria: 'Bodega y Vinos',
    subcategoria: 'Vinos tintos',
    stock_actual: 12,
    stock_minimo: 3,
    controla_stock: true,
    unidad_medida: 'Botella 750ml',
    activo: true,
    imagen: ''
  };

  localStorage.setItem('el_patron_cache_menu', JSON.stringify([dummyItem]));

  const updated = await menuService.update('prod_vino_test', {
    stock_actual: 18,
    precio_venta: 16000
  });

  assert.equal(updated.stock_actual, 18);
  assert.equal(updated.precio_venta, 16000);
  assert.equal(updated.stock_minimo, 3);
  assert.equal(updated.controla_stock, true);

  localStorage.removeItem('el_patron_cache_menu');
});

test('menuService delete y remove eliminan el producto y no reaparece en list()', async () => {
  const items: ProductoMenu[] = [
    {
      id_producto: 'prod_a_eliminar',
      nombre: 'Bebida a borrar',
      precio_venta: 2000,
      categoria: 'Bebidas sin alcohol',
      activo: true,
      imagen: ''
    },
    {
      id_producto: 'prod_que_queda',
      nombre: 'Bebida que permanece',
      precio_venta: 2500,
      categoria: 'Bebidas sin alcohol',
      activo: true,
      imagen: ''
    }
  ];

  localStorage.setItem('el_patron_cache_menu', JSON.stringify(items));

  await menuService.delete('prod_a_eliminar');

  const afterList = await menuService.list();
  assert.equal(afterList.length, 1);
  assert.equal(afterList[0].id_producto, 'prod_que_queda');
  assert.equal(afterList.find(p => p.id_producto === 'prod_a_eliminar'), undefined);

  localStorage.removeItem('el_patron_cache_menu');
  localStorage.removeItem('el_patron_deleted_menu_products');
});

test('isBeverageProduct detecta todas las bebidas del catálogo y persiste descuentos de stock_actual', async () => {
  const { isBeverageProduct } = await import('./menuService');
  const { INITIAL_PRODUCTOS_MENU } = await import('../data/initialData');

  const beverages = INITIAL_PRODUCTOS_MENU.filter(p => isBeverageProduct(p));
  assert.ok(beverages.length >= 115, `Se esperaban al menos 115 bebidas, se encontraron ${beverages.length}`);
  assert.ok(beverages.every(b => b.controla_stock === true));

  const sampleBev = beverages[0];
  localStorage.setItem('el_patron_cache_menu', JSON.stringify([sampleBev]));

  const initialStock = sampleBev.stock_actual ?? 24;
  const afterOrder = await menuService.update(sampleBev.id_producto, {
    stock_actual: initialStock - 3
  });
  assert.equal(afterOrder.stock_actual, initialStock - 3);

  const listAfter = await menuService.list();
  assert.equal(listAfter[0].stock_actual, initialStock - 3);

  localStorage.removeItem('el_patron_cache_menu');
  localStorage.removeItem('el_patron_beverage_stock_map');
});

test('menuService update persiste la edición completa de platos (nombre, precio, descripción, categoría, estado) sin revertir a valores antiguos', async () => {
  const dish: ProductoMenu = {
    id_producto: 'prod_plato_edit_test',
    nombre: 'Bife de Chorizo Tradicional',
    descripcion: 'Corte clásico de 400g con papas fritas.',
    precio_venta: 18500,
    categoria: 'Cortes a la Parrilla',
    activo: true,
    imagen: '/logo-el-patron.jpeg',
    tipo: 'plato',
    requiere_cocina: true,
    tiempo_preparacion_estimado: 15,
    alergenos: []
  };

  localStorage.setItem('el_patron_cache_menu', JSON.stringify([dish]));

  const updated = await menuService.update('prod_plato_edit_test', {
    nombre: 'Bife de Chorizo Especial El Patrón',
    descripcion: 'Corte corto madurado con papas rústicas.',
    precio_venta: 24900,
    categoria: 'Carnes',
    tiempo_preparacion_estimado: 20,
    alergenos: ['lactosa'],
    activo: false
  });

  assert.equal(updated.nombre, 'Bife de Chorizo Especial El Patrón');
  assert.equal(updated.descripcion, 'Corte corto madurado con papas rústicas.');
  assert.equal(updated.precio_venta, 24900);
  assert.equal(updated.tiempo_preparacion_estimado, 20);
  assert.deepEqual(updated.alergenos, ['lactosa']);
  assert.equal(updated.activo, false);

  // Simular que una fuente remota devuelve la fila desactualizada para el mismo id_producto
  localStorage.setItem('el_patron_cache_menu', JSON.stringify([dish]));

  const listAfter = await menuService.list();
  assert.equal(listAfter.length, 1);
  assert.equal(listAfter[0].nombre, 'Bife de Chorizo Especial El Patrón');
  assert.equal(listAfter[0].descripcion, 'Corte corto madurado con papas rústicas.');
  assert.equal(listAfter[0].precio_venta, 24900);
  assert.equal(listAfter[0].tiempo_preparacion_estimado, 20);
  assert.deepEqual(listAfter[0].alergenos, ['lactosa']);
  assert.equal(listAfter[0].activo, false);

  localStorage.removeItem('el_patron_cache_menu');
  localStorage.removeItem('el_patron_beverage_stock_map');
});

test('isBeverageProduct no clasifica como bebida platos de cocina que llevan vino o cerveza en el nombre', async () => {
  const { isBeverageProduct } = await import('./menuService');

  assert.equal(
    isBeverageProduct({
      id_producto: 'prod_plato_bondiola_malbec',
      nombre: 'Bondiola braseada al Malbec',
      categoria: 'Cortes a la Parrilla',
      tipo: 'plato',
      requiere_cocina: true
    }),
    false
  );

  assert.equal(
    isBeverageProduct({
      id_producto: 'prod_plato_pollo_cerveza',
      nombre: 'Pollo al disco a la cerveza negra',
      categoria: 'Comidas Criollas',
      tipo: 'plato'
    }),
    false
  );

  assert.equal(
    isBeverageProduct({
      id_producto: 'prod_pasta_sorrentinos_s',
      nombre: 'Sorrentinos S. Especial de la Casa',
      categoria: 'Pastas Artesanales',
      tipo: 'plato'
    }),
    false
  );
});

test('deduplicateMenuProducts preserva las gaseosas reales de Supabase (prod_coca_cola_original, prod_coca_cola_zero, prod_fanta, prod_sprite) con todo su stock y descarta solo genéricos inactivos (prod_gaseosa, prod_agua)', async () => {
  const { deduplicateMenuProducts } = await import('./menuService');

  const supabaseRows: ProductoMenu[] = [
    {
      id_producto: 'prod_gaseosa',
      nombre: 'Gaseosa Línea Cola Fría',
      precio_venta: 1200,
      categoria: 'Bebidas sin alcohol',
      stock_actual: 0,
      activo: false,
      imagen: ''
    },
    {
      id_producto: 'prod_coca_cola_original',
      nombre: 'Coca-Cola Sabor Original 350 Cc',
      precio_venta: 4000,
      categoria: 'Bebidas sin alcohol',
      subcategoria: 'Gaseosas',
      stock_actual: 10,
      stock_minimo: 12,
      controla_stock: true,
      tipo: 'bebida',
      activo: true,
      imagen: ''
    },
    {
      id_producto: 'prod_coca_cola_zero',
      nombre: 'Coca-Cola Sin Azúcar 350 Cc',
      precio_venta: 4000,
      categoria: 'Bebidas sin alcohol',
      subcategoria: 'Gaseosas',
      stock_actual: 29,
      stock_minimo: 12,
      controla_stock: true,
      tipo: 'bebida',
      activo: true,
      imagen: ''
    },
    {
      id_producto: 'prod_fanta',
      nombre: 'Fanta Naranja 350 Cc',
      precio_venta: 4000,
      categoria: 'Bebidas sin alcohol',
      subcategoria: 'Gaseosas',
      stock_actual: 43,
      stock_minimo: 12,
      controla_stock: true,
      tipo: 'bebida',
      activo: true,
      imagen: ''
    },
    {
      id_producto: 'prod_sprite',
      nombre: 'Sprite Sabor Original 350 Cc',
      precio_venta: 4000,
      categoria: 'Bebidas sin alcohol',
      subcategoria: 'Gaseosas',
      stock_actual: 38,
      stock_minimo: 12,
      controla_stock: true,
      tipo: 'bebida',
      activo: true,
      imagen: ''
    }
  ];

  const deduped = deduplicateMenuProducts(supabaseRows);
  assert.equal(deduped.length, 4);
  assert.equal(deduped.find(p => p.id_producto === 'prod_coca_cola_original')?.stock_actual, 10);
  assert.equal(deduped.find(p => p.id_producto === 'prod_coca_cola_zero')?.stock_actual, 29);
  assert.equal(deduped.find(p => p.id_producto === 'prod_fanta')?.stock_actual, 43);
  assert.equal(deduped.find(p => p.id_producto === 'prod_sprite')?.stock_actual, 38);
});



