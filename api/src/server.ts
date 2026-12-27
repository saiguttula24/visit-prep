import app from './app';

const port = Number(process.env.PORT) || 3100;

app.listen(port, (error) => {
  if (error) throw error;
  console.log(`The API of VisitPrep listens on http://localhost:${port}`);
});
