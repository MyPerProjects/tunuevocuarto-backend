module.exports = {
  apps: [
    {
      name: 'cuartech-api',
      script: './dist/main.js',
      cwd: __dirname,
      // IMPORTANTE: Mantener en 1 instancia (fork) porque las sesiones de WhatsApp,
      // WebSockets y el Cron diario corren en memoria del proceso.
      instances: 1,
      exec_mode: 'fork',
      kill_timeout: 10000,
      exp_backoff_restart_delay: 200,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
        TZ: 'America/Lima',
      },
    },
  ],
};
