# Instrucciones de implementación

Trabaja en peysec respetando AGENTS.md y SPEC.md locales. Plataforma VSA multiusuario/multicomercio: identity-access posee cuentas, sesiones y membresías; merchant perfiles comerciales; payments cobros y saldos; whatsapp comparticiones; reporting indicadores. app compone entradas públicas y coordina flujos.

Una persona puede comprar y vender en varios comercios. Aislar todos los registros por comercio y verificar usuario/membresía/permiso en servidor. El selector visual no concede acceso. No crear usuarios globales, contraseñas compartidas o acceso privado por defecto. No atribuir registros al comprador por coincidencia de teléfono o nombre.

Los módulos cliente usan API; no guardar credenciales en almacenamiento web. Cambios de contrato revisan consumidores. No introducir rótulos provisionales ni afirmar integración bancaria, correo verificado o envíos automáticos sin conexión real. Mantener centavos exactos, historial y separación mensaje/pago.

Actualizar docs/specs/pruebas con cambios; ejecutar npm run validate y npm run test:e2e. No modificar datos reales para pruebas de navegador: estas usan puertos y base separados.
