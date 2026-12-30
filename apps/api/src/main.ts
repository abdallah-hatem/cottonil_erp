import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { setup } from './app.setup';
import { machineServer } from './machine-server';
async function bootstrap() {
  const app = setup(await NestFactory.create(AppModule));
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT ?? 4201), '127.0.0.1');
  // The fingerprint machines' port, only when set: ICLOCK_HOST is this server's address on the
  // factory network. The API itself stays on 127.0.0.1.
  if (process.env.ICLOCK_PORT) {
    const machines = machineServer(app);
    await new Promise<void>((resolve, reject) => {
      machines.once('error', reject);
      machines.listen(
        Number(process.env.ICLOCK_PORT),
        process.env.ICLOCK_HOST || '127.0.0.1',
        resolve,
      );
    });
    app.getHttpServer().once('close', () => machines.close());
  }
}
void bootstrap();
