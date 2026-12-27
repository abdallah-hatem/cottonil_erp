// This entry runs directly in Node for both the source and compiled API.
const { parentPort, workerData } = require('node:worker_threads');
const { createWorker, OEM, PSM } = require('tesseract.js');

// One image (`input`), or several (`inputs`) read by one recognizer, their texts joined by form
// feeds; `line: true` reads each as a single text line.
async function read() {
  const worker = await createWorker('eng+ara', OEM.LSTM_ONLY, {
    langPath: workerData.langPath,
    cacheMethod: 'none',
    errorHandler: () => {},
  });
  try {
    await worker.setParameters({
      tessedit_pageseg_mode: workerData.line ? PSM.SINGLE_LINE : PSM.SINGLE_BLOCK,
    });
    const texts = [];
    for (const input of workerData.inputs ?? [workerData.input]) {
      texts.push((await worker.recognize(Buffer.from(input))).data.text);
    }
    return texts.join('\f');
  } finally {
    await worker.terminate();
  }
}

read().then(
  (text) => parentPort.postMessage(text),
  () => parentPort.postMessage(null),
);
