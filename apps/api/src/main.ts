import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { setup } from './app.setup';
async function bootstrap() {
  const app = setup(await NestFactory.create(AppModule));
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT ?? 4201), '127.0.0.1');
}
void bootstrap();
