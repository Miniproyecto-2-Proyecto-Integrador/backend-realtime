// Compartido por UID entre conexiones y salas. Conserva solo ventanas activas.
export function crearLimiteChat(maximo = 20, ventanaMs = 10_000, ahora = Date.now) {
  const ventanas = new Map<string, { fin: number; cantidad: number }>();
  return (uid: string): boolean => {
    const tiempo = ahora();
    for (const [clave, valor] of ventanas) if (valor.fin <= tiempo) ventanas.delete(clave);
    let ventana = ventanas.get(uid);
    if (!ventana) {
      if (ventanas.size >= 10000) return false;
      ventana = { fin: tiempo + ventanaMs, cantidad: 0 };
      ventanas.set(uid, ventana);
    }
    return ++ventana.cantidad <= maximo;
  };
}
