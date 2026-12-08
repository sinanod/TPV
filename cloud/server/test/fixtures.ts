// Todos los servicios contratados: los tests de cada funcionalidad no prueban
// el plan (eso lo hace modules.test.ts).
export const ALL_MODULES = {
  create: [
    { module: "tpv", quantity: 10 },
    { module: "comandero", quantity: 10 },
    { module: "pedidos_online", quantity: 1 },
    { module: "pago_mesa", quantity: 1 },
  ],
};
