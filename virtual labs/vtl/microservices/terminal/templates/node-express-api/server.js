const { createApp } = require("./app");
const port = process.env.PORT || 3000;
createApp().listen(port, "127.0.0.1", () => console.log(`Notes API on http://127.0.0.1:${port}`));
