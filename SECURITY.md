# Segurança

O StageScript está na versão 0.1.0, é mantido por uma pessoa e não tem prazo garantido de resposta
nem passou por auditoria de segurança. Só a versão mais recente da branch `main` recebe correções.

Para relatar um problema, abra uma
[issue](https://github.com/profraooliveira/StageScript/issues). Ela é pública: não inclua senhas,
chaves nem dados de terceiros. Se os detalhes permitirem atacar alguém, descreva só a área afetada
e peça um canal reservado.

Dois pontos a ter em conta:

- `npm run server` é um servidor de desenvolvimento, só para a própria máquina. Não o exponha.
- Um `.sts` é um programa: compilado, roda com os mesmos poderes de qualquer script da página.
  Não carregue arquivos de origem que você não conhece.
