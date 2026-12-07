const fs = require("fs");
const path = require("path");
const marked = require("../util/Markdown");

exports.getGuidelines = (req, res, next) => {
    const primary = path.join(__dirname, "../config/community_guidelines.md");
    const fallback = path.join(__dirname, "../config/community_guidelines.example.md");
    const file = fs.existsSync(primary) ? primary : fallback;
    fs.readFile(file, "utf8", (err, data) => {
        if(err || !data) return next();
        marked(data, (err, markdown) => {
            if(err || !markdown) return next();
            return req.responseFactory.sendRenderedResponse("public/markdown-document", {
                pageTitle: "Правила",
                pageDesc: "Правила участия в новогоднем пиксельном холсте && 2027.",
                md: markdown
            });
        });
    });
};
