/* Anotador — configuración.
   googleClientId: el «ID de cliente» OAuth del proyecto de Google Cloud (tipo «Aplicación web»).
   No es secreto: identifica a la app ante Google. */
(function (A) {
  'use strict';
  A.CONFIG = {
    googleClientId: '218223698870-d19gk83l06cv2urrg87b8ngk5hjqf5d0.apps.googleusercontent.com',
    driveScope: 'https://www.googleapis.com/auth/drive.file',
    // Selector de archivos de Google («Desde Google Drive»): número del proyecto y clave de API (pública, limitada a este sitio y a la API Picker).
    googleAppId: '218223698870',
    googleApiKey: 'AIzaSyAUnN-xbTfNsg_RDvIG116KLJn75irlUCI',
    appVersion: '0.3.2'
  };
})(window.A = window.A || {});
