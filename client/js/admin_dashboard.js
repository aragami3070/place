function reloadData() {
    placeAjax.get("/api/admin/stats", null, null, () => {
        setTimeout(reloadData, 2000);
    }).then((data) => {
        $("#users-online").text(data.stats.online.toLocaleString());
        $("#new-accounts").text(data.stats.signups24h.toLocaleString());
        $("#pixels-placed").text(data.stats.pixelsPlaced24h.toLocaleString());
        $("#pixels-placed-2").text(data.stats.pixelsPerMin.toLocaleString());
    }).catch(() => {});
}

$(document).ready(function() {
    reloadData();
    $("#board-size-form").submit(function(e) {
        e.preventDefault();
        var form = $(this);
        var input = form.find("#board-size");
        var button = form.find("button[type=submit]").prop("disabled", true);
        placeAjax.post("/api/admin/board-size", { size: input.val() }, "Не удалось изменить размер поля.", () => button.prop("disabled", false)).then((data) => {
            input.val(data.size).attr("min", data.size);
            form.find(".help-block").text(`Текущий размер: ${data.size} × ${data.size}. Уменьшение недоступно; максимум — 4096.`);
        }).catch(() => {});
    });
});