# Neb---nucleo-educacao-website
Site institucional desenvolvido para apresentar a escola, divulgar informações, exibir atividades educacionais e facilitar a comunicação entre a instituição, os responsáveis e a comunidade.

## Entrega e publicação

Antes de publicar, copie `.env.example` para `.env.local` e substitua os valores institucionais: `VITE_SCHOOL_EMAIL`, `VITE_SCHOOL_INSTAGRAM`, `VITE_SCHOOL_WHATSAPP`, `VITE_SCHOOL_PHONE`, `VITE_SCHOOL_ADDRESS`, `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.

O formulário de matrícula não confirma uma inscrição falsa: ele abre um e-mail pré-preenchido e só funciona depois de configurar `VITE_SCHOOL_EMAIL`. Os dados devem ser revisados pela secretaria antes do envio.

### Verificações locais

```bash
npm install
npm run build
npm run test:auth
npm run start:server
```

O health check da API fica em `/api/health`. Em produção, configure `NODE_ENV=production`, `JWT_SECRET` forte, `COOKIE_SECURE=true`, `CORS_ORIGIN` com o domínio publicado e aplique as migrations no banco antes de liberar o mural.

As rotas `/api/classes` e `/api/secretaria/alunos` continuam bloqueadas até que o schema definitivo de turmas e alunos seja confirmado; elas não são chamadas pela página pública atual.

