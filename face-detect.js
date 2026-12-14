$(function () {
  console.log("Face detection script loaded");

  var PHOTO = "upload_photograph";
  var FACE_CONF = 0.3, FEATURE_VIS = 0.5, PERSON_CONF = 0.4;
  var MP = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest";
  var M = "https://storage.googleapis.com/mediapipe-models/";
  var MODELS = {
    face: M + "face_detector/blaze_face_short_range/float16/latest/blaze_face_short_range.tflite",
    mesh: M + "face_landmarker/face_landmarker/float16/1/face_landmarker.task",
    pose: M + "pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
    object: M + "object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite"
  };
  var models = null, activeField = null;

  console.log("Photo field on this page:", $("#" + PHOTO + "-tr").length > 0);

  function loadModels() {
    if (!models) {
      models = import(MP + "/vision_bundle.mjs").then(function (mp) {
        return mp.FilesetResolver.forVisionTasks(MP + "/wasm").then(function (v) {
          function base(url) { return { modelAssetPath: url, delegate: "CPU" }; }
          return Promise.all([
            mp.FaceDetector.createFromOptions(v, {
              baseOptions: base(MODELS.face), runningMode: "IMAGE", minDetectionConfidence: FACE_CONF
            }),
            mp.FaceLandmarker.createFromOptions(v, {
              baseOptions: base(MODELS.mesh), runningMode: "IMAGE", numFaces: 5,
              minFaceDetectionConfidence: FACE_CONF, minFacePresenceConfidence: FACE_CONF
            }),
            mp.PoseLandmarker.createFromOptions(v, {
              baseOptions: base(MODELS.pose), runningMode: "IMAGE", numPoses: 5,
              minPoseDetectionConfidence: 0.3, minPosePresenceConfidence: 0.3
            }),
            mp.ObjectDetector.createFromOptions(v, {
              baseOptions: base(MODELS.object), runningMode: "IMAGE",
              scoreThreshold: PERSON_CONF, categoryAllowlist: ["person"]
            })
          ]).then(function (r) {
            return { face: r[0], mesh: r[1], pose: r[2], object: r[3] };
          });
        });
      });
    }
    return models;
  }

  function makeCanvas(img, angle, sx, sy, sw, sh) {
    var scale = Math.min(1, 1280 / Math.max(sw, sh));
    var w = Math.round(sw * scale), h = Math.round(sh * scale);
    var swap = angle % 180 !== 0;
    var c = document.createElement("canvas");
    c.width = swap ? h : w;
    c.height = swap ? w : h;
    var ctx = c.getContext("2d");
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(angle * Math.PI / 180);
    ctx.drawImage(img, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
    return c;
  }

  function views(img) {
    var W = img.width, H = img.height, list = [];
    [0, 90, 180, 270].forEach(function (a) { list.push(makeCanvas(img, a, 0, 0, W, H)); });
    [0, 0.4].forEach(function (fx) {
      [0, 0.4].forEach(function (fy) {
        list.push(makeCanvas(img, 0, W * fx, H * fy, W * 0.6, H * 0.6));
      });
    });
    list.push(makeCanvas(img, 0, W * 0.2, H * 0.2, W * 0.6, H * 0.6));
    return list;
  }

  function featureVisible(pose) {
    for (var i = 0; 10 >= i; i++) {
      var p = pose[i];
      if (p && (p.visibility === undefined || p.visibility > FEATURE_VIS)) return true;
    }
    return false;
  }

  function findProblem(m, img) {
    var list = views(img);
    for (var i = 0; list.length > i; i++) {
      var v = list[i];
      if (m.face.detect(v).detections.length) return "a face";
      if (m.mesh.detect(v).faceLandmarks.length) return "a face";
      var poses = m.pose.detect(v).landmarks || [];
      for (var j = 0; poses.length > j; j++) {
        if (featureVisible(poses[j])) return "facial features (eyes, nose, mouth or ears)";
      }
      if (m.object.detect(v).detections.length) return "a person";
    }
    return null;
  }

  function uploadButtons(input) {
    return $(input).closest(".ui-dialog, .modal, form").find("button, input[type=submit], input[type=button]")
      .filter(function () { return /upload/i.test($(this).text() + " " + ($(this).val() || "")); });
  }

  function lock(input, locked) {
    uploadButtons(input).prop("disabled", locked).css("opacity", locked ? 0.5 : 1);
  }

  function message(input, msg, colour) {
    var box = $(input).siblings(".face-msg");
    if (!box.length) {
      var div = document.createElement("div");
      div.className = "face-msg";
      div.style.marginTop = "6px";
      div.style.fontWeight = "bold";
      $(input).after(div);
      box = $(div);
    }
    box.text(msg).css("color", colour || "#444");
  }

  function reject(input, msg) {
    input.value = "";
    lock(input, true);
    message(input, msg, "#ff0000");
  }

  function isPhotoUpload(input) {
    var dialogField = $(input).closest("form").find('input[name="field_name"]').val();
    var field = activeField || dialogField || input.name || "";
    if (field && field !== PHOTO && !$("#" + field + "-tr").length) field = "";
    if (!field) {
      var uploadRows = $("tr[id$='-tr']").filter(function () {
        return $(this).find("[onclick*='filePopUp'], .fileuploadlink, input[type=file]").length > 0;
      });
      if (uploadRows.length === 1 && uploadRows.attr("id") === PHOTO + "-tr") field = PHOTO;
    }
    console.log("Upload for field:", field || "unknown", "| clicked:", activeField, "| dialog:", dialogField, "| input:", input.name);
    return field === PHOTO;
  }

  function release(input) {
    lock(input, false);
    $(input).siblings(".face-msg").remove();
  }

  function rememberField(e) {
    var el = e.target;
    if (!el || !el.closest || el.closest(".ui-dialog, .modal")) return;
    var withClick = el.closest("[onclick]");
    var m = String(withClick ? withClick.getAttribute("onclick") : "").match(/filePopUp\(\s*['"]([^'"]+)/);
    var row = el.closest("tr[id$='-tr']");
    if (!m && !row) return;
    activeField = m ? m[1] : row.id.replace(/-tr$/, "");
    console.log("Clicked field:", activeField);
    if (activeField !== PHOTO) {
      $(".ui-dialog input[type=file], .modal input[type=file]").each(function () { release(this); });
    }
  }

  ["mousedown", "touchstart", "click", "keydown"].forEach(function (type) {
    document.addEventListener(type, rememberField, true);
  });

  $(document).on("change", "input[type=file]", function () {
    var input = this, file = input.files && input.files[0];
    console.log("File chosen:", file && file.name);
    if (!file) return;
    if (!isPhotoUpload(input)) return release(input);
    lock(input, true);
    if (file.type.indexOf("image/") !== 0) return reject(input, "Please choose a picture file (JPG or PNG).");
    message(input, "Checking picture for faces and facial features...");

    loadModels().then(function (m) {
      return createImageBitmap(file).then(function (img) {
        var problem = findProblem(m, img);
        console.log("Check result:", problem || "nothing found");
        if (problem) return reject(input, "This picture contains " + problem + ". Please choose a picture without any people or faces.");
        lock(input, false);
        message(input, "No face or facial features detected. You can now upload the picture.", "#1e8449");
      });
    }).catch(function (e) {
      console.error("Face detection:", e);
      reject(input, "The face check could not run. Please try again or contact the study team.");
    });
  });

  $(document).on("click", ".ui-dialog button, .modal button", function (e) {
    if ($(this).prop("disabled")) { e.preventDefault(); e.stopImmediatePropagation(); }
  });

  loadModels().then(function () { console.log("MediaPipe models ready"); })
    .catch(function (e) { console.error("MediaPipe failed to load:", e); });
});
