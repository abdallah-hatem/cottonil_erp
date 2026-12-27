// This entry runs directly in Node for both the source and compiled API.
const { parentPort, workerData } = require('node:worker_threads');
const { createWorker, OEM, PSM } = require('tesseract.js');

// `line`: the input is one Arabic line. `lines`: answer with each line's place, not plain text.
async function read() {
  const worker = await createWorker(workerData.line ? 'ara' : 'eng+ara', OEM.LSTM_ONLY, {
    langPath: workerData.langPath,
    cacheMethod: 'none',
    errorHandler: () => {},
  });
  try {
    await worker.setParameters({
      tessedit_pageseg_mode: workerData.line ? PSM.SINGLE_LINE : PSM.SINGLE_BLOCK,
    });
    const input = Buffer.from(workerData.input);
    if (!workerData.lines) return (await worker.recognize(input)).data.text;
    // Each line with its place on the page, as JSON: [{ text, top, bottom }].
    const { data } = await worker.recognize(input, {}, { blocks: true });
    const lines = (data.blocks ?? [])
      .flatMap((block) => block.paragraphs)
      .flatMap((paragraph) => paragraph.lines)
      .map(({ text, bbox }) => ({ text, top: bbox.y0, bottom: bbox.y1 }));
    return JSON.stringify(lines);
  } finally {
    await worker.terminate();
  }
}

read().then(
  (text) => parentPort.postMessage(text),
  () => parentPort.postMessage(null),
);
