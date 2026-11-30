/* Anotador — configuración.
   googleClientId: el «ID de cliente» OAuth del proyecto de Google Cloud (tipo «Aplicación web»).
   No es secreto: identifica a la app ante Google. */
(function (A) {
  'use strict';
  A.CONFIG = {
    googleClientId: '218223698870-d19gk83l06cv2urrg87b8ngk5hjqf5d0.apps.googleusercontent.com',
    driveScope: 'https://www.googleapis.com/auth/drive.file',
    appVersion: '0.3.0'
  };
})(window.A = window.A || {});
