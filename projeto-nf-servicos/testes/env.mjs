// Deve ser o primeiro import: deixa a senha rápida nos testes (no sistema de verdade são 600 mil voltas).
process.env.NF_PBKDF2_VOLTAS = process.env.NF_PBKDF2_VOLTAS || '2000';
