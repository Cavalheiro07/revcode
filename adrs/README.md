# Registros de decisões de arquitetura (ADRs)

Uma decisão por arquivo, no formato do [modelo](0000-modelo.md): título, status, contexto, decisão, alternativas consideradas e consequências. ADR aceito não se edita: um ADR novo o substitui.

| ADR | Decisão | Status |
|---|---|---|
| [0001](0001-monolito-modular-e-servico-de-ia.md) | Backend como monólito modular e as IAs num serviço separado | aceito |
| [0002](0002-postgres-e-mongodb.md) | PostgreSQL para o jogo e MongoDB para as preferências | aceito |
| [0003](0003-gabarito-pelo-auditor.md) | O gabarito vem do auditor determinístico, não do modelo | aceito |
| [0004](0004-modelos-proprios-em-cpu.md) | Modelos treinados pelo grupo, servidos em CPU com llama.cpp | aceito |
| [0005](0005-fluxo-de-contribuicao.md) | Main protegido, PR revisado e merge commit como estratégia única | aceito |
| [0006](0006-modelos-num-dataset-publico.md) | Modelos de IA num dataset público, na versão mais recente | substituído pelo 0007 |
| [0007](0007-versao-fixa-dos-modelos.md) | Versão dos modelos fixada no repositório | aceito |
| [0008](0008-camada-anticorrupcao-e-resiliencia.md) | Nova tentativa, tempo limite e camada anticorrupção na integração com as IAs | substituído pelo 0011 |
| [0009](0009-organizacao-interna-por-funcionalidade.md) | Backend organizado por funcionalidade, com a composição num ponto só | aceito |
| [0010](0010-implantacao-com-docker-compose.md) | Implantação com Docker Compose numa máquina | aceito |
| [0011](0011-tempo-limite-sem-nova-tentativa.md) | Tempo limite estourado não gera nova tentativa na integração com as IAs | aceito |
