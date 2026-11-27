import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.setGlobalPrefix("api");
  app.enableCors();
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, "0.0.0.0");
  if (process.env.NODE_ENV === "production" && !process.env.COUNTER_TOKEN?.trim()) {
    console.warn("AVISO: COUNTER_TOKEN vazio. Qualquer pessoa pode enviar contagens e zerar a demo (POST /api/dev/reset).");
  }
  console.log(`API em http://localhost:${port}/api`);
}
void bootstrap();
