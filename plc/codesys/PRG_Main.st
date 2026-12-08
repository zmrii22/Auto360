(* =====================================================================
   AutoLine 360 - PRG_Main  (cyclic task, 20 ms)
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Educational simulation logic. NOT a safety program. Do not connect to
   real machinery. Safety functions belong in rated safety hardware.
   Mirrors: VirtualController.scan() (packages/controller/src/controller.ts)

   Deterministic scan order, identical to the TypeScript model:
     1  HMI requests -> one-scan events; settings validation (ALM-012)
     2  edge detection and exit de-duplication (FB_Counter)
     3  link supervision (heartbeat)
     4  product tracking (FB_ProductTracker)
     5  diverters (FB_Diverter)
     6  alarm conditions and events (FB_AlarmManager)
     7  sequence incl. fault trip (FB_MachineSequence)
     8  drive and stall supervision (FB_ConveyorDrive)
     9  output image and HMI status
   ===================================================================== *)

PROGRAM PRG_Main
VAR
    fbSeq        : FB_MachineSequence;
    fbAlarms     : FB_AlarmManager;
    fbTracker    : FB_ProductTracker;
    fbDivA       : FB_Diverter;
    fbDivB       : FB_Diverter;
    fbDrive      : FB_ConveyorDrive;
    fbExitA      : FB_Counter;
    fbExitB      : FB_Counter;
    fbReject     : FB_Counter;
    rtEntry      : R_TRIG;
    rtClassify   : R_TRIG;
    tonEntryDwell: TON;

    eMode        : E_MachineMode := E_MachineMode.MODE_AUTO;
    udiNowMs     : UDINT;

    (* one-scan copies of HMI pulses *)
    xStart, xStop, xReset, xAck, xJogA, xJogB, xJogConv, xResetCounters, xApply : BOOL;

    (* link supervision *)
    udiHbPrev    : UDINT;
    tSinceHb     : TIME;
    xLinkOk      : BOOL := TRUE;

    xPermissives : BOOL;
    xPrecheckOK  : BOOL;
    xManualOK    : BOOL;
    xBatchDone   : BOOL;
    xLanePause   : BOOL;
    xAutoMotion  : BOOL;
    xSettingBad  : BOOL;
    xDivEnable   : BOOL;
    udiCounted   : UDINT;
    axCond       : ARRAY[1..14] OF BOOL;
    axEvt        : ARRAY[1..14] OF BOOL;
    i            : USINT;
END_VAR

udiNowMs := udiNowMs + TIME_TO_UDINT(GVL_Config.tScanCycle);

(* ---- 1. HMI requests become one-scan events ---- *)
xStart := GVL_HMI.HMI_StartPulse OR GVL_IO.DI_StartPB;
xStop  := GVL_HMI.HMI_StopPulse  OR GVL_IO.DI_StopPB;
xReset := GVL_HMI.HMI_ResetPulse OR GVL_IO.DI_ResetPB;
xAck   := GVL_HMI.HMI_AcknowledgeAlarm;
xJogA  := GVL_HMI.HMI_ManualJogDivA;
xJogB  := GVL_HMI.HMI_ManualJogDivB;
xJogConv := GVL_HMI.HMI_ManualJogConveyor;
xResetCounters := GVL_HMI.HMI_ResetCounters AND fbSeq.eState = E_MachineState.ST_IDLE;
xApply := GVL_HMI.HMI_ApplySettings;
GVL_HMI.HMI_StartPulse := FALSE;
GVL_HMI.HMI_StopPulse := FALSE;
GVL_HMI.HMI_ResetPulse := FALSE;
GVL_HMI.HMI_AcknowledgeAlarm := FALSE;
GVL_HMI.HMI_ManualJogDivA := FALSE;
GVL_HMI.HMI_ManualJogDivB := FALSE;
GVL_HMI.HMI_ManualJogConveyor := FALSE;
GVL_HMI.HMI_ResetCounters := FALSE;
GVL_HMI.HMI_ApplySettings := FALSE;
GVL_HMI.HMI_LastCommandRejected := FALSE;

(* Mode changes only in IDLE. *)
IF fbSeq.eState = E_MachineState.ST_IDLE THEN
    IF GVL_HMI.HMI_ManualModeRequest THEN eMode := E_MachineMode.MODE_MANUAL; END_IF;
    IF GVL_HMI.HMI_AutoModeRequest THEN eMode := E_MachineMode.MODE_AUTO; END_IF;
END_IF;
GVL_HMI.HMI_ManualModeRequest := FALSE;
GVL_HMI.HMI_AutoModeRequest := FALSE;

(* Settings: all-or-nothing, range-checked; rejection keeps the old value. *)
xSettingBad := FALSE;
IF xApply THEN
    xSettingBad :=
        GVL_HMI.HMI_SpeedSetpoint < GVL_Config.rSpeedMin OR GVL_HMI.HMI_SpeedSetpoint > GVL_Config.rSpeedMax
        OR GVL_HMI.HMI_TargetCount > GVL_Config.udiTargetMax
        OR GVL_HMI.HMI_FeedIntervalMs < GVL_Config.uiFeedIntervalMin OR GVL_HMI.HMI_FeedIntervalMs > GVL_Config.uiFeedIntervalMax
        OR GVL_HMI.HMI_LaneCapacityA < GVL_Config.uiLaneCapacityMin OR GVL_HMI.HMI_LaneCapacityA > GVL_Config.uiLaneCapacityMax
        OR GVL_HMI.HMI_LaneCapacityB < GVL_Config.uiLaneCapacityMin OR GVL_HMI.HMI_LaneCapacityB > GVL_Config.uiLaneCapacityMax
        OR (GVL_HMI.HMI_LaneFullRulePause <> GVL_Config.xLaneFullRulePause
            AND (fbSeq.eState = E_MachineState.ST_RUNNING OR fbSeq.eState = E_MachineState.ST_PRECHECK));
    IF xSettingBad THEN
        GVL_HMI.HMI_LastCommandRejected := TRUE;
        GVL_HMI.HMI_RejectCode := 5;
    ELSE
        GVL_Config.rSpeedSetpoint := GVL_HMI.HMI_SpeedSetpoint;
        GVL_Config.udiTargetCount := GVL_HMI.HMI_TargetCount;
        GVL_Config.uiFeedIntervalMs := GVL_HMI.HMI_FeedIntervalMs;
        GVL_Config.uiLaneCapacityA := GVL_HMI.HMI_LaneCapacityA;
        GVL_Config.uiLaneCapacityB := GVL_HMI.HMI_LaneCapacityB;
        GVL_Config.xLaneFullRulePause := GVL_HMI.HMI_LaneFullRulePause;
    END_IF;
END_IF;

(* ---- 2. Edges and exit de-duplication ---- *)
rtEntry(CLK := GVL_IO.DI_PE_Entry);
rtClassify(CLK := GVL_IO.DI_PE_Classify);
fbExitA(xSensor := GVL_IO.DI_PE_ExitA);
fbExitB(xSensor := GVL_IO.DI_PE_ExitB);
fbReject(xSensor := GVL_IO.DI_PE_Reject);

(* ---- 3. Link supervision ---- *)
IF GVL_HMI.HMI_HeartbeatCounter <> udiHbPrev THEN
    udiHbPrev := GVL_HMI.HMI_HeartbeatCounter;
    tSinceHb := T#0MS;
ELSIF tSinceHb <= GVL_Config.tHeartbeatTimeout THEN
    tSinceHb := tSinceHb + GVL_Config.tScanCycle;
END_IF;
xLinkOk := tSinceHb <= GVL_Config.tHeartbeatTimeout;

(* ---- 4. Tracking ---- *)
xAutoMotion := fbSeq.eState = E_MachineState.ST_RUNNING OR fbSeq.eState = E_MachineState.ST_STOPPING;
fbTracker(
    diEncoderPulses := GVL_IO.AI_EncoderPulses,
    xRunCommanded   := GVL_IO.DO_ConveyorRun AND fbSeq.eState = E_MachineState.ST_RUNNING,
    xEntryEdge      := rtEntry.Q,
    xClassifyEdge   := rtClassify.Q,
    xClassA         := GVL_IO.DI_ClassA,
    xClassB         := GVL_IO.DI_ClassB,
    xExitAAccepted  := fbExitA.xAccepted,
    xExitBAccepted  := fbExitB.xAccepted,
    xRejectAccepted := fbReject.xAccepted,
    xLaneAFull      := GVL_IO.DI_LaneA_Full,
    xLaneBFull      := GVL_IO.DI_LaneB_Full,
    rSpeedSetpoint  := GVL_Config.rSpeedSetpoint,
    xDivAReady      := fbDivA.xReady AND GVL_IO.DI_DivA_Home AND GVL_IO.DI_AirHealthy AND xAutoMotion,
    xDivBReady      := fbDivB.xReady AND GVL_IO.DI_DivB_Home AND GVL_IO.DI_AirHealthy AND xAutoMotion,
    xPurge          := fbSeq.xResetAccepted AND fbAlarms.xPurgeTracking,
    xClearLatches   := fbSeq.xResetAccepted AND NOT fbAlarms.xPurgeTracking,
    xResetCounters  := xResetCounters);

(* ---- 5. Diverters ---- *)
xManualOK := eMode = E_MachineMode.MODE_MANUAL AND fbSeq.eState = E_MachineState.ST_IDLE
             AND GVL_IO.DI_EStopHealthy AND GVL_IO.DI_GuardHealthy AND GVL_IO.DI_AirHealthy;
xDivEnable := fbSeq.eState <> E_MachineState.ST_FAULT AND GVL_IO.DI_AirHealthy;
fbDivA(xFire := fbTracker.xFireA OR (xJogA AND xManualOK), xEnable := xDivEnable,
       xHomeFb := GVL_IO.DI_DivA_Home, xExtendedFb := GVL_IO.DI_DivA_Extended, xAirOk := GVL_IO.DI_AirHealthy,
       tHold := SEL(xJogA, GVL_Config.tDiverterHold, GVL_Config.tJogDiverter),
       xReset := fbSeq.xResetAccepted);
fbDivB(xFire := fbTracker.xFireB OR (xJogB AND xManualOK), xEnable := xDivEnable,
       xHomeFb := GVL_IO.DI_DivB_Home, xExtendedFb := GVL_IO.DI_DivB_Extended, xAirOk := GVL_IO.DI_AirHealthy,
       tHold := SEL(xJogB, GVL_Config.tDiverterHold, GVL_Config.tJogDiverter),
       xReset := fbSeq.xResetAccepted);

(* ---- 6. Alarms ---- *)
tonEntryDwell(IN := GVL_IO.DI_PE_Entry AND GVL_IO.AI_ActualSpeed > GVL_Config.rStandstillSpeed,
              PT := GVL_Config.tEntryDwellLimit);
FOR i := 1 TO 14 DO axCond[i] := FALSE; axEvt[i] := FALSE; END_FOR;
axCond[1] := NOT GVL_IO.DI_EStopHealthy;
axCond[2] := NOT GVL_IO.DI_GuardHealthy;
axCond[3] := GVL_IO.DI_DriveFault
             OR ((fbSeq.eState = E_MachineState.ST_RUNNING OR fbSeq.eState = E_MachineState.ST_STOPPING)
                 AND NOT GVL_IO.DI_DriveReady AND GVL_IO.DI_EStopHealthy AND GVL_IO.DI_GuardHealthy);
axCond[4] := NOT GVL_IO.DI_AirHealthy;
axCond[6] := tonEntryDwell.Q;
axCond[8] := GVL_IO.DI_LaneA_Full OR GVL_IO.DI_LaneB_Full;
axCond[9] := NOT xLinkOk;
axEvt[5]  := fbDrive.xStallDetected OR fbTracker.xTravelTimeoutEvt;
axEvt[7]  := fbDivA.xErrorRaised OR fbDivB.xErrorRaised;
axEvt[10] := fbTracker.xAmbiguousEvt;
axEvt[11] := fbTracker.xMissedExitEvt;
axEvt[12] := xSettingBad;
axEvt[13] := fbSeq.xPrecheckTimeout;
axEvt[14] := fbTracker.xUntrackedExitEvt;
fbAlarms(axCondition := axCond, axEvent := axEvt, xAcknowledgeAll := xAck,
         xReset := xReset AND fbSeq.eState = E_MachineState.ST_FAULT
                   AND NOT (fbDivA.xError AND NOT GVL_IO.DI_DivA_Home)
                   AND NOT (fbDivB.xError AND NOT GVL_IO.DI_DivB_Home),
         udiNowMs := udiNowMs);

(* ---- 7. Sequence ---- *)
xPermissives := GVL_IO.DI_EStopHealthy AND GVL_IO.DI_GuardHealthy AND GVL_IO.DI_AirHealthy
                AND GVL_IO.DI_DriveReady AND NOT GVL_IO.DI_DriveFault
                AND GVL_IO.DI_DivA_Home AND GVL_IO.DI_DivB_Home
                AND xLinkOk AND NOT fbAlarms.xTripping
                AND NOT (GVL_Config.xLaneFullRulePause AND (GVL_IO.DI_LaneA_Full OR GVL_IO.DI_LaneB_Full));
xPrecheckOK := GVL_IO.DI_DriveReady AND NOT GVL_IO.DI_DriveFault AND GVL_IO.DI_AirHealthy
               AND GVL_IO.DI_DivA_Home AND GVL_IO.DI_DivB_Home
               AND GVL_IO.DI_GuardHealthy AND GVL_IO.DI_EStopHealthy;
udiCounted := fbTracker.udiAcceptedA + fbTracker.udiAcceptedB + fbTracker.udiRejected;
xBatchDone := GVL_Config.udiTargetCount > 0 AND udiCounted >= GVL_Config.udiTargetCount;
xLanePause := GVL_Config.xLaneFullRulePause AND (GVL_IO.DI_LaneA_Full OR GVL_IO.DI_LaneB_Full);

fbSeq(xStartReq := xStart, xStopReq := xStop, xResetReq := xReset, eMode := eMode,
      xPermissivesOK := xPermissives, xPrecheckOK := xPrecheckOK,
      xTripping := fbAlarms.xTripping,
      xResetAllowed := fbAlarms.xResetAllowed
                       AND NOT (fbDivA.xError AND NOT GVL_IO.DI_DivA_Home)
                       AND NOT (fbDivB.xError AND NOT GVL_IO.DI_DivB_Home),
      xBatchComplete := xBatchDone, xLanePause := xLanePause,
      xAtStandstill := GVL_IO.AI_ActualSpeed <= GVL_Config.rStandstillSpeed,
      rSpeedRef := GVL_IO.AO_SpeedRef);
IF fbSeq.xStartIgnored THEN
    GVL_HMI.HMI_LastCommandRejected := TRUE;
    GVL_HMI.HMI_RejectCode := 3;
END_IF;
IF xReset AND fbSeq.eState = E_MachineState.ST_FAULT AND NOT fbSeq.xResetAccepted THEN
    GVL_HMI.HMI_LastCommandRejected := TRUE;
    GVL_HMI.HMI_RejectCode := 4;
END_IF;

(* ---- 8. Drive ---- *)
fbDrive(eState := fbSeq.eState, xManualMode := eMode = E_MachineMode.MODE_MANUAL,
        xJogRequest := xJogConv, xJogPermitted := xManualOK,
        xDriveReady := GVL_IO.DI_DriveReady, xDriveFault := GVL_IO.DI_DriveFault,
        rSetpoint := GVL_Config.rSpeedSetpoint, rActualSpeed := GVL_IO.AI_ActualSpeed);

(* ---- 9. Output image: safe defaults unless explicitly commanded ---- *)
GVL_IO.DO_ConveyorRun  := fbDrive.xRun;
GVL_IO.AO_SpeedRef     := fbDrive.rSpeedRef;
GVL_IO.DO_FeederEnable := fbSeq.eState = E_MachineState.ST_RUNNING
                          AND NOT (GVL_Config.udiTargetCount > 0 AND fbTracker.udiEntered >= GVL_Config.udiTargetCount);
GVL_IO.DO_DivA_Extend  := fbDivA.xCmdExtend AND fbSeq.eState <> E_MachineState.ST_FAULT;
GVL_IO.DO_DivB_Extend  := fbDivB.xCmdExtend AND fbSeq.eState <> E_MachineState.ST_FAULT;
GVL_IO.DO_LampGreen    := fbSeq.eState = E_MachineState.ST_RUNNING;
GVL_IO.DO_LampAmber    := fbSeq.eState = E_MachineState.ST_PRECHECK OR fbSeq.eState = E_MachineState.ST_STOPPING
                          OR (fbSeq.eState = E_MachineState.ST_IDLE AND (eMode = E_MachineMode.MODE_MANUAL OR xPermissives));
GVL_IO.DO_LampRed      := fbSeq.eState = E_MachineState.ST_FAULT OR fbAlarms.xHighPresent;
GVL_IO.DO_Buzzer       := fbAlarms.xUnackedMediumUp;

GVL_HMI.HMI_State := fbSeq.eState;
GVL_HMI.HMI_Mode := eMode;
GVL_HMI.HMI_PermissivesOK := xPermissives;
GVL_HMI.HMI_FirstFault := fbAlarms.eFirstTrip;
GVL_HMI.HMI_AlarmPresent := fbAlarms.axPresent;
GVL_HMI.HMI_AlarmUnacked := fbAlarms.axUnacked;
GVL_HMI.HMI_CountA := fbTracker.udiAcceptedA;
GVL_HMI.HMI_CountB := fbTracker.udiAcceptedB;
GVL_HMI.HMI_CountReject := fbTracker.udiRejected;
GVL_HMI.HMI_CountEntered := fbTracker.udiEntered;
GVL_HMI.HMI_CountRerouted := fbTracker.udiRerouted;
GVL_HMI.HMI_SlotsInFlight := fbTracker.usiCount;
END_PROGRAM
