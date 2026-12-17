// Datos de prueba (comercio, usuarios y productos). Se completa en el módulo 1.
async function main(): Promise<void> {
  console.log('Seed: no hay datos de prueba todavía.');
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
