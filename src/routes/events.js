import express from "express";
import { createEvent, createEvents, correctGameEvents, deleteEvents, acknowledgeEvents, getEvents, deleteEvent } from "../controllers/eventsController.js";

const router = express.Router();

router.post("/", createEvent);
router.post("/batch", createEvents);
router.post("/correction", correctGameEvents);
router.post("/delete", deleteEvents);
router.post("/acknowledgements", acknowledgeEvents);
router.get("/", getEvents);
router.delete("/:remoteId", deleteEvent);

export default router;
