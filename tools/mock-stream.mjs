import { createServer } from 'node:http';

// Мини-апстрим MiniMax: медленный поток, чтобы было видно реал-тайм печатание.
const ops = {
  summary: 'Собрал экран',
  ops: [
    {
      op: 'add_node',
      node: {
        id: 'n_hdr',
        type: 'rect',
        name: 'Шапка',
        x: 40,
        y: 40,
        w: 1080,
        h: 72,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        fill: '#14161A',
        stroke: null,
        strokeWidth: 1,
        radius: 12
      }
    },
    {
      op: 'add_node',
      node: {
        id: 'n_title',
        type: 'text',
        name: 'Заголовок',
        x: 40,
        y: 180,
        w: 700,
        h: 90,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        fill: '#14161A',
        stroke: null,
        strokeWidth: 1,
        radius: 0,
        text: 'Лендинг для курса',
        fontSize: 48,
        fontWeight: 800,
        fontFamily: 'Manrope, system-ui, sans-serif',
        align: 'left',
        lineHeight: 1.15
      }
    }
  ]
};

const prose =
  'Собираю экран. Разложил на блоки: шапка, крупный заголовок и две карточки преимуществ. Сетка 8pt, радиус 12, один акцентный цвет.\n\n';

const full = prose + JSON.stringify(ops);
const chunks = full.match(/.{1,32}/gs) ?? [full];

createServer((req, res) => {
  if (req.url.endsWith('/models')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: [{ id: 'mock-model' }] }));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const think = 'Разбираю задачу: сначала шапка, потом заголовок и блок преимуществ. Сетка 8pt, один радиус 12, акцент #14161A. ';
  const thinkChunks = think.match(/.{1,30}/gs) ?? [think];
  let i = 0;
  let t = 0;
  const timer = setInterval(() => {
    if (t < thinkChunks.length) {
      res.write(
        'data: ' +
          JSON.stringify({ choices: [{ delta: { reasoning_content: thinkChunks[t] } }] }) +
          '\n\n'
      );
      t++;
    } else if (i < chunks.length) {
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: chunks[i] } }] }) + '\n\n');
      i++;
    } else {
      res.write('data: [DONE]\n\n');
      res.end();
      clearInterval(timer);
    }
  }, 160);
}).listen(8797, '127.0.0.1', () => console.log('mock stream on 8797'));
