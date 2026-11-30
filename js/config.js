/* Anotador — configuración.
   googleClientId: el «ID de cliente» OAuth del proyecto de Google Cloud (tipo «Aplicación web»).
   No es secreto: identifica a la app ante Google. */
(function (A) {
  'use strict';
  A.CONFIG = {
    googleClientId: '',
    driveScope: 'https://www.googleapis.com/auth/drive.file',
    appVersion: '0.2.0'
  };
})(window.A = window.A || {});
