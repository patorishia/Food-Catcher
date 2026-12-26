# NutriDash · Food Catcher

Jogo de captura de alimentos com a câmara, p5.js e deteção de poses com ml5.js.

## Executar

Na pasta do projeto, inicie um servidor local.

```sh
python -m http.server 8000
```

Abra `http://localhost:8000`, selecione **Enable camera** e permita o acesso à câmara. O modelo MoveNet é descarregado quando a câmara é ativada, pelo que a primeira utilização requer ligação à Internet.

Mantenha o nariz na zona verde durante três segundos para começar. Apanhe os alimentos saudáveis, evite os de comida rápida e levante ambos os cotovelos acima dos ombros para ativar o modo especial. A maçã dourada também ativa esse modo. O jogo pausa se deixar de detetar o jogador.

## Testes

Com Node.js 18 ou superior, execute os testes da lógica do jogo.

```sh
node --test game-core.test.js
```

Os ficheiros `p5.js`, `p5.sound.min.js` e `ml5.js` são bibliotecas de terceiros incluídas no projeto. A lógica do jogo encontra-se em `game-core.js` e a integração com a câmara e a apresentação em `sketch.js`.
