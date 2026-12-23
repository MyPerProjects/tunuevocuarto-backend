const dotenv = require('dotenv');
// Cargamos tu archivo .env local
dotenv.config();

module.exports = {
  apps: [
    {
      name: 'cuartech-api',
      script: './dist/main.js',
      env: {
        // Aquí le pasamos todas las variables de tu .env a PM2
        ...process.env
      }
    }
  ]
};
