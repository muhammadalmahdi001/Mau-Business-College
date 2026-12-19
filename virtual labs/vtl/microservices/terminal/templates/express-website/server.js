const { createApp } = require("./app");
// In the shared lab every learner has their own port in $PORT. 0.0.0.0 lets the Preview panel reach the app.
const port = process.env.PORT || 3000;
createApp().listen(port, "0.0.0.0", () =>
  console.log(`Running on port ${port}. Press Preview above the terminal.`),
);
