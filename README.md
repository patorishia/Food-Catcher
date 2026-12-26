# Food Catcher

Jogo arcade de alimentação equilibrada controlado pelo nariz através da câmara, com uma alternativa de teclado.

## Executar

Na pasta do projeto, inicia um servidor local.

```sh
python -m http.server 8000
```

Abre `http://localhost:8000`. Seleciona **Jogar agora** e permite a câmara. O modelo MoveNet requer acesso à Internet para descarregar os pesos na primeira utilização. A câmara funciona em localhost ou HTTPS. Também podes selecionar **teclado** e usar as setas ou WASD.

Mantém o nariz na zona iluminada durante três segundos para começar. Apanha fruta, vegetais, proteína e cereais. Cada grupo distinto completa parte do prato. Um prato completo dá quatro pontos de bónus. Evita os extras para conservar as vidas. A maçã dourada ativa temporariamente uma chuva de alimentos.

Os quatro níveis avançam aos 10, 24 e 42 pontos. A velocidade e a frequência dos alimentos aumentam gradualmente. O jogo pausa automaticamente quando deixa de detetar o jogador.

## Testes

```sh
node --test game-core.test.js
```

`game-core.js` contém a lógica do jogo. `sketch.js` integra a câmara, o áudio e a apresentação com p5.js. Os ficheiros p5.js, p5.sound e ml5.js são bibliotecas de terceiros incluídas no projeto. As ilustrações SVG originais estão em `art/`.
